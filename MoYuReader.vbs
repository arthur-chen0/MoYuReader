Option Explicit
Dim fso, app, strDir, cfgPath, cfgFile, line, eqPos, k, v, guiPyw, launchPyw
Set fso = CreateObject("Scripting.FileSystemObject")
Set app = CreateObject("Shell.Application")
strDir = fso.GetParentFolderName(WScript.ScriptFullName)
launchPyw = strDir & "\launch_app.pyw"
cfgPath = strDir & "\.venv\pyvenv.cfg"
guiPyw = ""

If fso.FileExists(cfgPath) Then
    Set cfgFile = fso.OpenTextFile(cfgPath, 1)
    Do Until cfgFile.AtEndOfStream
        line = Trim(cfgFile.ReadLine)
        eqPos = InStr(line, "=")
        If eqPos > 0 Then
            k = LCase(Trim(Left(line, eqPos - 1)))
            v = Trim(Mid(line, eqPos + 1))
            If k = "home" Then
                guiPyw = v & "\pythonw.exe"
                Exit Do
            End If
        End If
    Loop
    cfgFile.Close
End If

If guiPyw = "" Or Not fso.FileExists(guiPyw) Then
    guiPyw = strDir & "\.venv\Scripts\pythonw.exe"
End If

If fso.FileExists(guiPyw) And fso.FileExists(launchPyw) Then
    app.ShellExecute guiPyw, """" & launchPyw & """", strDir, "open", 1
Else
    MsgBox "Cannot find Python runtime. Please run uv sync first.", vbCritical, "MoYuReader"
End If
