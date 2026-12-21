Option Explicit
Dim id, svc, proc, pattern, owner, domain, net, result
id=CLng(WScript.Arguments(0))
If id<1 Then WScript.Quit 2
Set svc=GetObject("winmgmts:\\.\root\cimv2")
Set net=CreateObject("WScript.Network")
Set pattern=New RegExp
pattern.IgnoreCase=True
pattern.Pattern="^(""[^""]+""|\S+)\s+(server|boot)\.mjs(\s+--lan)?\s*$"
For Each proc In svc.ExecQuery("SELECT * FROM Win32_Process WHERE Name='node.exe' AND ProcessId=" & id)
 If IsNull(proc.CommandLine) Then WScript.Quit 3
 If Not pattern.Test(proc.CommandLine) Then WScript.Quit 4
 If proc.GetOwner(owner,domain)<>0 Then WScript.Quit 5
 If LCase(owner)<>LCase(net.UserName) Or LCase(domain)<>LCase(net.UserDomain) Then WScript.Quit 6
 result=proc.Terminate(0)
 WScript.Quit result
Next
WScript.Quit 7
