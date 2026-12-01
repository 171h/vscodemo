const
  SetupMutexName = '{#AppMutex}setup';
  ErrorAlreadyExists = 183;

var
  CurrentUserRadio: TNewRadioButton;
  AllUsersRadio: TNewRadioButton;
  RestartingForScope: Boolean;
  OriginalNextButtonClick: TNotifyEvent;
  ScopeHintLabel: TNewStaticText;
  ActiveScopeDirectory: String;
  PreviewingOtherScope: Boolean;
  SetupMutexHandle: THandle;

function CreateScopeMutex(Attributes: LongWord; InitialOwner: Boolean; Name: String): THandle;
  external 'CreateMutexW@kernel32.dll stdcall';
function CloseScopeMutex(Handle: THandle): Boolean;
  external 'CloseHandle@kernel32.dll stdcall';

function GetInstallAppId(Param: String): String;
begin
  if IsAdminInstallMode() then
    Result := ExpandConstant('{#SystemAppId}')
  else
    Result := ExpandConstant('{#UserAppId}');
end;

function GetInstallNameVersion(Param: String): String;
begin
  Result := '{#NameVersion}';
  if not IsAdminInstallMode() then
    Result := Result + ' (User)';
end;

function GetEnvironmentRootKey(): Integer;
begin
  if IsAdminInstallMode() then
    Result := HKLM
  else
    Result := HKCU;
end;

function GetEnvironmentKey(): String;
begin
  if IsAdminInstallMode() then
    Result := 'System\CurrentControlSet\Control\Session Manager\Environment'
  else
    Result := 'Environment';
end;

function UninstallKey(AppId: String): String;
begin
  Result := 'SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\' + AppId + '_is1';
end;

procedure DeinitializeSetup();
begin
  if SetupMutexHandle <> 0 then begin
    CloseScopeMutex(SetupMutexHandle);
    SetupMutexHandle := 0;
  end;
end;

function AcquireSetupMutex(): Boolean;
var
  ErrorCode: Integer;
begin
  // Use the same mutex name as older installers and the application updater.
  SetupMutexHandle := CreateScopeMutex(0, False, SetupMutexName);
  ErrorCode := DLLGetLastError();
  Result := (SetupMutexHandle <> 0) and (ErrorCode <> ErrorAlreadyExists);
  if not Result then begin
    DeinitializeSetup();
    Log('Could not acquire the setup mutex: ' + IntToStr(ErrorCode));
    SuppressibleMsgBox(CustomMessage('InstallScopeAlreadyRunning'), mbError, MB_OK, IDOK);
  end;
end;

function InitializeSetup(): Boolean;
begin
  Result := AcquireSetupMutex();
  if not Result or WizardSilent() or IsAdminInstallMode() then
    exit;

  if IsAdmin() and (MsgBox(FmtMessage(CustomMessage('InstallScopeElevatedUser'), ['{#NameShort}']), mbConfirmation, MB_YESNO) <> IDYES) then begin
    Result := False;
    exit;
  end;

  if RegKeyExists(HKLM64, UninstallKey(ExpandConstant('{#SystemAppId}'))) then
    Result := MsgBox(FmtMessage(CustomMessage('InstallScopeExistingSystem'), ['{#NameShort}']), mbConfirmation, MB_YESNO) = IDYES;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := ((PageID = wpWelcome) or (PageID = wpInfoBefore))
    and (ExpandConstant('{param:installscoperestart|0}') = '1');
end;

procedure CancelButtonClick(CurPageID: Integer; var Cancel, Confirm: Boolean);
begin
  if RestartingForScope then
    Confirm := False;
end;

function ScopeDirectoryPreview(AllUsers: Boolean): String;
var
  RootKey: Integer;
  AppId: String;
  DefaultDir: String;
begin
  if AllUsers then begin
    RootKey := HKLM64;
    AppId := ExpandConstant('{#SystemAppId}');
    DefaultDir := '{commonpf}\{#DirName}';
  end else begin
    RootKey := HKCU64;
    AppId := ExpandConstant('{#UserAppId}');
    DefaultDir := '{userpf}\{#DirName}';
  end;
  if not RegQueryStringValue(RootKey, UninstallKey(AppId), 'InstallLocation', Result) or (Result = '') then
    Result := ExpandConstant(DefaultDir);
end;

procedure InstallScopeChanged(Sender: TObject);
var
  OtherScopeSelected: Boolean;
begin
  OtherScopeSelected := AllUsersRadio.Checked <> IsAdminInstallMode();
  if OtherScopeSelected = PreviewingOtherScope then
    exit;

  if OtherScopeSelected then begin
    ActiveScopeDirectory := WizardForm.DirEdit.Text;
    WizardForm.DirEdit.Text := ScopeDirectoryPreview(AllUsersRadio.Checked);
  end else
    WizardForm.DirEdit.Text := ActiveScopeDirectory;

  PreviewingOtherScope := OtherScopeSelected;
  WizardForm.DirEdit.ReadOnly := OtherScopeSelected;
  WizardForm.DirBrowseButton.Enabled := not OtherScopeSelected;
  ScopeHintLabel.Visible := OtherScopeSelected;
end;

procedure InstallScopeNextButtonClick(Sender: TObject);
var
  Arguments: String;
  Mode: String;
  ExitCode: Integer;
  Started: Boolean;
begin
  if (WizardForm.CurPageID <> wpSelectDir) or (AllUsersRadio.Checked = IsAdminInstallMode()) then begin
    OriginalNextButtonClick(Sender);
    exit;
  end;

  if AllUsersRadio.Checked then
    Mode := '/ALLUSERS'
  else
    Mode := '/CURRENTUSER';
  Arguments := Mode + ' /LANG=' + ActiveLanguage() + ' /installscoperestart=1';
  Log('Restarting the directory page with ' + Mode);
  WizardForm.Hide;
  DeinitializeSetup();

  Started := False;
  ExitCode := 0;
  try
    // Inno Setup applies the new scope before it initializes the wizard and requests elevation
    // for /ALLUSERS. Relaunch as the initiating Windows user when leaving the elevated mode.
    if IsAdminInstallMode() then
      Started := ExecAsOriginalUser(ExpandConstant('{srcexe}'), Arguments, '', SW_SHOWNORMAL, ewWaitUntilTerminated, ExitCode)
    else
      Started := Exec(ExpandConstant('{srcexe}'), Arguments, '', SW_SHOWNORMAL, ewWaitUntilTerminated, ExitCode);
  except
    Log(GetExceptionMessage());
  end;

  if (Started and (ExitCode = 0)) or not AcquireSetupMutex() then begin
    RestartingForScope := True;
    WizardForm.Close;
    exit;
  end;

  CurrentUserRadio.Checked := not IsAdminInstallMode();
  AllUsersRadio.Checked := IsAdminInstallMode();
  InstallScopeChanged(nil);
  WizardForm.Show;
  if not Started then
    MsgBox(FmtMessage(CustomMessage('InstallScopeRestartError'), [SysErrorMessage(ExitCode)]), mbError, MB_OK);
end;

procedure InitializeWizard();
var
  Top: Integer;
begin
  if WizardSilent() or (ExpandConstant('{param:update|false}') <> 'false') then
    exit;

  Top := WizardForm.DirEdit.Top + WizardForm.DirEdit.Height + ScaleY(12);
  CurrentUserRadio := TNewRadioButton.Create(WizardForm);
  CurrentUserRadio.Parent := WizardForm.SelectDirPage;
  CurrentUserRadio.SetBounds(WizardForm.DirEdit.Left, Top, WizardForm.DirBrowseButton.Left + WizardForm.DirBrowseButton.Width - WizardForm.DirEdit.Left, ScaleY(20));
  CurrentUserRadio.Caption := CustomMessage('InstallForCurrentUser');
  CurrentUserRadio.Checked := not IsAdminInstallMode();

  AllUsersRadio := TNewRadioButton.Create(WizardForm);
  AllUsersRadio.Parent := WizardForm.SelectDirPage;
  AllUsersRadio.SetBounds(CurrentUserRadio.Left, Top + CurrentUserRadio.Height, CurrentUserRadio.Width, CurrentUserRadio.Height);
  AllUsersRadio.Caption := CustomMessage('InstallForAllUsers');
  AllUsersRadio.Checked := IsAdminInstallMode();

  ScopeHintLabel := TNewStaticText.Create(WizardForm);
  ScopeHintLabel.Parent := WizardForm.SelectDirPage;
  ScopeHintLabel.Left := CurrentUserRadio.Left;
  ScopeHintLabel.Top := AllUsersRadio.Top + AllUsersRadio.Height + ScaleY(4);
  ScopeHintLabel.Caption := CustomMessage('InstallScopeRestartHint');
  ScopeHintLabel.Visible := False;
  CurrentUserRadio.OnClick := @InstallScopeChanged;
  AllUsersRadio.OnClick := @InstallScopeChanged;
  OriginalNextButtonClick := WizardForm.NextButton.OnClick;
  WizardForm.NextButton.OnClick := @InstallScopeNextButtonClick;
end;
