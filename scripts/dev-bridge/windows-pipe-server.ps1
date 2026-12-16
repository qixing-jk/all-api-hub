param(
  [Parameter(Mandatory = $true)]
  [string]$PipeName
)

$ErrorActionPreference = "Stop"

$source = @'
using System;
using System.Collections.Concurrent;
using System.IO;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading.Tasks;

public static class AahDevBridgePipeServer
{
    private static readonly ConcurrentDictionary<string, TaskCompletionSource<string>> Pending =
        new ConcurrentDictionary<string, TaskCompletionSource<string>>();
    private static readonly object OutputLock = new object();

    public static void Run(string pipeName)
    {
        var security = new PipeSecurity();
        security.SetAccessRuleProtection(true, false);
        security.AddAccessRule(new PipeAccessRule(
            WindowsIdentity.GetCurrent().User,
            PipeAccessRights.ReadWrite | PipeAccessRights.CreateNewInstance,
            AccessControlType.Allow));
        Task.Run(new Action(ReadResponses));
        bool ready = false;
        while (true)
        {
            var pipe = new NamedPipeServerStream(
                pipeName,
                PipeDirection.InOut,
                254,
                PipeTransmissionMode.Byte,
                PipeOptions.Asynchronous,
                4096,
                4096,
                security);
            if (!ready)
            {
                Console.Out.WriteLine("READY");
                ready = true;
            }
            pipe.WaitForConnection();
            Task.Run(() => HandleClient(pipe));
        }
    }

    private static void HandleClient(NamedPipeServerStream pipe)
    {
        string requestId = null;
        try
        {
            using (pipe)
            using (var reader = new StreamReader(pipe, Encoding.UTF8, false, 4096, true))
            using (var writer = new StreamWriter(pipe, new UTF8Encoding(false), 4096, true))
            {
                writer.AutoFlush = true;
                var line = reader.ReadLine();
                if (line == null || line.Length > 16384) return;

                requestId = Guid.NewGuid().ToString("N");
                var response = new TaskCompletionSource<string>(
                    TaskCreationOptions.RunContinuationsAsynchronously);
                Pending[requestId] = response;
                var encoded = Convert.ToBase64String(Encoding.UTF8.GetBytes(line));
                lock (OutputLock) Console.Out.WriteLine(requestId + "\t" + encoded);
                writer.WriteLine(response.Task.GetAwaiter().GetResult());
            }
        }
        catch
        {
        }
        finally
        {
            if (requestId != null)
            {
                TaskCompletionSource<string> ignored;
                Pending.TryRemove(requestId, out ignored);
                lock (OutputLock) Console.Out.WriteLine("DONE " + requestId);
            }
        }
    }

    private static void ReadResponses()
    {
        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            var separator = line.IndexOf('\t');
            if (separator <= 0) continue;
            TaskCompletionSource<string> pending;
            if (!Pending.TryGetValue(line.Substring(0, separator), out pending)) continue;
            var response = Encoding.UTF8.GetString(
                Convert.FromBase64String(line.Substring(separator + 1)));
            pending.TrySetResult(response);
        }
    }
}
'@

$null = Add-Type -TypeDefinition $source
[AahDevBridgePipeServer]::Run($PipeName)
