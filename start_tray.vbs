Set WshShell = CreateObject("WScript.Shell")
Set FSO = CreateObject("Scripting.FileSystemObject")
BaseDir = FSO.GetParentFolderName(WScript.ScriptFullName)
PythonW = BaseDir & "\.venv\Scripts\pythonw.exe"
RunPy = BaseDir & "\run.py"
WshShell.CurrentDirectory = BaseDir
WshShell.Run """" & PythonW & """ """ & RunPy & """ --tray", 0, False
