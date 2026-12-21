Option Explicit
Dim shell,folder,args,cmd,q,app
Set shell=CreateObject("Shell.Application")
Set args=WScript.Arguments
q=Chr(34)
If args(0)="folder" Then
 Set folder=shell.BrowseForFolder(0,"ComfyUI / Portable root",1,0)
 If Not folder Is Nothing Then WScript.Echo folder.Self.Path
Else
 cmd="advfirewall firewall delete rule name=Frame-Hotspot-" & args(1) & "-v041"
 If args(0)="allow" Then
  cmd="advfirewall firewall add rule name=Frame-Hotspot-" & args(1) & "-v041 dir=in action=allow protocol=TCP localport=" & args(1) & " localip=" & args(2) & " remoteip=" & args(3) & " program=" & q & args(4) & q & " profile=any"
 End If
 app=CreateObject("WScript.Shell").ExpandEnvironmentStrings("%SystemRoot%\System32\netsh.exe")
 shell.ShellExecute app,cmd,"","runas",1
End If
