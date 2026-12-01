; Define the task tree and registry entries from the same list of file types.
#define Task ""
#define Extension ""
#define TypeName ""
#define Icon ""
#sub EmitAssociation
#ifdef DefineAssociationTasks
Name: "{#Task}"; Description: "{#Extension}"
#else
Root: HKA; Subkey: "Software\Classes\{#Extension}\OpenWithProgids"; ValueType: none; ValueName: "{#RegValueName}{#Extension}"; Flags: deletevalue; Tasks: not {#Task}; Check: OwnsAssociation('{#Extension}')
Root: HKA; Subkey: "Software\Classes\{#RegValueName}{#Extension}"; ValueType: none; Flags: deletekey; Tasks: not {#Task}; Check: OwnsAssociation('{#Extension}')
Root: HKA; Subkey: "Software\Classes\{#Extension}\OpenWithProgids"; ValueType: none; ValueName: "{#RegValueName}"; Flags: deletevalue uninsdeletevalue; Tasks: {#Task}
Root: HKA; Subkey: "Software\Classes\{#Extension}\OpenWithProgids"; ValueType: string; ValueName: "{#RegValueName}{#Extension}"; ValueData: ""; Flags: uninsdeletevalue; Tasks: {#Task}
Root: HKA; Subkey: "Software\Classes\{#RegValueName}{#Extension}"; ValueType: string; ValueName: ""; ValueData: "{cm:SourceFile,{#TypeName}}"; Flags: uninsdeletekey; Tasks: {#Task}
Root: HKA; Subkey: "Software\Classes\{#RegValueName}{#Extension}"; ValueType: string; ValueName: "AppUserModelID"; ValueData: "{#AppUserId}"; Flags: uninsdeletekey; Tasks: {#Task}
Root: HKA; Subkey: "Software\Classes\{#RegValueName}{#Extension}\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\{#VersionedResourcesFolder}\resources\app\resources\win32\{#Icon}"; Tasks: {#Task}
Root: HKA; Subkey: "Software\Classes\{#RegValueName}{#Extension}\shell\open"; ValueType: string; ValueName: "Icon"; ValueData: """{app}\{#ExeBasename}.exe"""; Tasks: {#Task}
Root: HKA; Subkey: "Software\Classes\{#RegValueName}{#Extension}\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#ExeBasename}.exe"" ""%1"""; Tasks: {#Task}
#endif
#endsub
#define Association(str Id, str Ext, str Label, str IconName) \
  (Task = "associatewithfiles\ext_" + Id, Extension = Ext, TypeName = Label, Icon = IconName, EmitAssociation)

#include "file-associations\types.iss"
