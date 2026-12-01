var
  AdditionalTasksPanel: TPanel;
  AdditionalTaskBoxes: array of TNewCheckBox;
  UpdatingAdditionalTasks: Boolean;

procedure SyncAdditionalTaskBoxes();
var
  Index: Integer;
  Tasks: TNewCheckListBox;
begin
  Tasks := WizardForm.TasksList;
  UpdatingAdditionalTasks := True;
  try
    for Index := 0 to GetArrayLength(AdditionalTaskBoxes) - 1 do
      if AdditionalTaskBoxes[Index] <> nil then
        AdditionalTaskBoxes[Index].State := Tasks.State[Index];
  finally
    UpdatingAdditionalTasks := False;
  end;
end;

procedure AdditionalTaskClicked(Sender: TObject);
var
  Tasks: TNewCheckListBox;
  Index: Integer;
begin
  if UpdatingAdditionalTasks then
    exit;

  Tasks := WizardForm.TasksList;
  Index := TNewCheckBox(Sender).Tag;
  case Tasks.State[Index] of
    cbUnchecked: Tasks.CheckItem(Index, coCheckWithChildren);
    cbChecked: Tasks.CheckItem(Index, coUncheck);
    cbGrayed:
      if not Tasks.CheckItem(Index, coCheckWithChildren) then
        Tasks.CheckItem(Index, coUncheck);
  end;
  SyncAdditionalTaskBoxes();
end;

<event('CurPageChanged')>
procedure LayoutAdditionalTasks(PageID: Integer);
var
  Tasks: TNewCheckListBox;
  LabelControl: TNewStaticText;
  Box: TNewCheckBox;
  Measure: TBitmap;
  Index, Left, Top, RowHeight, Indent, BoxWidth: Integer;
begin
  if (PageID <> wpSelectTasks) or WizardSilent() then
    exit;

  // Keep Inno Setup's task list as the selection model for command-line options,
  // previous choices, the ready page, and registry entries.
  Tasks := WizardForm.TasksList;
  Tasks.Show;
  if AdditionalTasksPanel <> nil then
    AdditionalTasksPanel.Free;
  SetArrayLength(AdditionalTaskBoxes, 0);
  SetArrayLength(AdditionalTaskBoxes, Tasks.Items.Count);

  AdditionalTasksPanel := TPanel.Create(WizardForm);
  AdditionalTasksPanel.Parent := WizardForm.SelectTasksPage;
  AdditionalTasksPanel.BevelOuter := bvNone;
  AdditionalTasksPanel.SetBounds(Tasks.Left, Tasks.Top, Tasks.Width, Tasks.Height);
  AdditionalTasksPanel.Hide;

  Measure := TBitmap.Create;
  try
    Measure.Canvas.Font.Assign(Tasks.Font);
    RowHeight := Tasks.MinItemHeight;
    Indent := ScaleX(24);
    Left := 0;
    Top := 0;

    for Index := 0 to Tasks.Items.Count - 1 do begin
      if Tasks.ItemLevel[Index] = 0 then begin
        if Left <> 0 then
          Top := Top + RowHeight;
        Left := 0;
      end;

      if Tasks.ItemObject[Index] = nil then begin
        LabelControl := TNewStaticText.Create(AdditionalTasksPanel);
        LabelControl.Parent := AdditionalTasksPanel;
        LabelControl.Font.Assign(Tasks.Font);
        LabelControl.SetBounds(0, Top + ScaleY(2), Tasks.Width, RowHeight);
        LabelControl.Caption := Tasks.ItemCaption[Index];
        Top := Top + RowHeight;
      end else begin
        Box := TNewCheckBox.Create(AdditionalTasksPanel);
        Box.Parent := AdditionalTasksPanel;
        Box.Font.Assign(Tasks.Font);
        Box.Caption := Tasks.ItemCaption[Index];
        Box.Tag := Index;
        Box.Enabled := Tasks.ItemEnabled[Index];

        if Tasks.ItemLevel[Index] = 0 then begin
          Box.SetBounds(0, Top, Tasks.Width, RowHeight);
          Top := Top + RowHeight;
        end else begin
          BoxWidth := Measure.Canvas.TextWidth(Box.Caption) + ScaleX(28);
          if BoxWidth > Tasks.Width - Indent then
            BoxWidth := Tasks.Width - Indent;
          if Left = 0 then
            Left := Indent;
          if Left + BoxWidth > Tasks.Width then begin
            Left := Indent;
            Top := Top + RowHeight;
          end;
          Box.SetBounds(Left, Top, BoxWidth, RowHeight);
          Left := Left + BoxWidth + ScaleX(8);
        end;

        Box.OnClick := @AdditionalTaskClicked;
        AdditionalTaskBoxes[Index] := Box;
      end;
    end;
  finally
    Measure.Free;
  end;

  if Left <> 0 then
    Top := Top + RowHeight;
  // If a very large list exceeds the page, the native checklist remains scrollable.
  if Top > Tasks.Height then
    exit;

  SyncAdditionalTaskBoxes();
  Tasks.Hide;
  AdditionalTasksPanel.Show;
end;
