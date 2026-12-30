[CmdletBinding()]
param(
    [Parameter(Mandatory=$true,Position=0)][string]$Script,
    [Parameter(ValueFromRemainingArguments=$true)][string[]]$ScriptArgs
)
$ErrorActionPreference='Stop'
$env:RUNQUOR_HIDDEN_TESTS='1'
# Create a private desktop for this test process tree. Never switch the user's desktop.
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
public static class RunquorHiddenTests {
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct Startup {
        public int cb; public string reserved, desktop, title;
        public int x,y,width,height,xChars,yChars,fill,flags;
        public short show,reservedSize; public IntPtr reservedData,input,output,error;
    }
    [StructLayout(LayoutKind.Sequential)] struct ProcessInfo {public IntPtr process,thread;public uint pid,tid;}
    [StructLayout(LayoutKind.Sequential)] struct Limits {
        public long processTime,jobTime; public uint flags;
        public UIntPtr minWorking,maxWorking; public uint active;
        public UIntPtr affinity; public uint priority,scheduling;
    }
    [StructLayout(LayoutKind.Sequential)] struct Io {public ulong readOps,writeOps,otherOps,readBytes,writeBytes,otherBytes;}
    [StructLayout(LayoutKind.Sequential)] struct ExtendedLimits {public Limits basic;public Io io;public UIntPtr processMemory,jobMemory,peakProcess,peakJob;}
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateDesktop(string name,IntPtr device,IntPtr mode,uint flags,uint access,IntPtr security);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr handle);
    [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
    [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool GetUserObjectInformation(IntPtr handle,int index,StringBuilder value,int length,out int needed);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr security,string name);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int kind,ref ExtendedLimits value,int length);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool CreateProcess(string application,StringBuilder command,IntPtr processSecurity,IntPtr threadSecurity,bool inherit,uint flags,IntPtr environment,string directory,ref Startup startup,out ProcessInfo process);
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int handle);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetHandleInformation(IntPtr handle,uint mask,uint flags);
    [DllImport("kernel32.dll",SetLastError=true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle,uint milliseconds);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process,out uint exitCode);
    [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process,uint exitCode);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    static Exception Error(){return new Win32Exception(Marshal.GetLastWin32Error());}
    static string Quote(string value){
        var text=new StringBuilder("\"");int slashes=0;
        foreach(char c in value){if(c=='\\'){slashes++;continue;}if(c=='"')text.Append('\\',slashes*2+1).Append(c);else text.Append('\\',slashes).Append(c);slashes=0;}
        return text.Append('\\',slashes*2).Append('"').ToString();
    }
    public static int Run(string executable,string script,string[] args,string directory){
        var station=new StringBuilder(512);int needed;
        if(!GetUserObjectInformation(GetProcessWindowStation(),2,station,1024,out needed))throw Error();
        string name="RunquorTests"+Guid.NewGuid().ToString("N");
        Environment.SetEnvironmentVariable("RUNQUOR_TEST_DESKTOP",station.ToString()+"\\"+name);
        IntPtr desktop=CreateDesktop(name,IntPtr.Zero,IntPtr.Zero,0,0x10000000,IntPtr.Zero);
        if(desktop==IntPtr.Zero)throw Error();
        IntPtr job=IntPtr.Zero;var process=new ProcessInfo();
        try{
            job=CreateJobObject(IntPtr.Zero,null);if(job==IntPtr.Zero)throw Error();
            var limits=new ExtendedLimits();limits.basic.flags=0x2000;
            if(!SetInformationJobObject(job,9,ref limits,Marshal.SizeOf(typeof(ExtendedLimits))))throw Error();
            var startup=new Startup();startup.cb=Marshal.SizeOf(typeof(Startup));startup.desktop=station.ToString()+"\\"+name;
            startup.flags=0x101;startup.show=0;startup.input=GetStdHandle(-10);startup.output=GetStdHandle(-11);startup.error=GetStdHandle(-12);
            foreach(var handle in new[]{startup.input,startup.output,startup.error})if(handle!=IntPtr.Zero&&handle!=new IntPtr(-1))SetHandleInformation(handle,1,1);
            var command=new StringBuilder(Quote(executable)+" "+Quote(script));
            foreach(string arg in args??new string[0])command.Append(' ').Append(Quote(arg));
            if(!CreateProcess(executable,command,IntPtr.Zero,IntPtr.Zero,true,0x08000004,IntPtr.Zero,directory,ref startup,out process))throw Error();
            if(!AssignProcessToJobObject(job,process.process)){TerminateProcess(process.process,1);throw Error();}
            if(ResumeThread(process.thread)==0xffffffff)throw Error();
            if(WaitForSingleObject(process.process,600000)!=0)throw new TimeoutException("Hidden test process exceeded ten minutes.");
            uint code;if(!GetExitCodeProcess(process.process,out code))throw Error();return (int)code;
        }finally{
            if(job!=IntPtr.Zero)CloseHandle(job);
            if(process.thread!=IntPtr.Zero)CloseHandle(process.thread);
            if(process.process!=IntPtr.Zero)CloseHandle(process.process);
            CloseDesktop(desktop);
        }
    }
}
'@
$nodePath=(Get-Command node).Source
$scriptPath=(Resolve-Path -LiteralPath $Script).Path
exit [RunquorHiddenTests]::Run($nodePath,$scriptPath,$ScriptArgs,(Get-Location).Path)
