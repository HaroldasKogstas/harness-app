using System;
using System.IO;
using System.Net;
using System.Reflection;
using System.Text;
using System.Threading;

[assembly: AssemblyTitle("Harness git helper")]
[assembly: AssemblyDescription("Shows the questions and the editors of git in the Harness.")]
[assembly: AssemblyProduct("Harness")]
[assembly: AssemblyCompany("Harness")]
[assembly: AssemblyVersion("1.0.0.0")]

static class GitHelper
{
    static int Main(string[] args)
    {
        string url = Environment.GetEnvironmentVariable("HARNESS_GIT_HELPER_URL");
        string token = Environment.GetEnvironmentVariable("HARNESS_GIT_HELPER_TOKEN");
        if (string.IsNullOrEmpty(url) || string.IsNullOrEmpty(token))
        {
            Console.Error.WriteLine("The git helper of the Harness runs only inside a Git operation of the Harness.");
            return 1;
        }
        string kind = "askpass";
        string argument = args.Length > 0 ? args[0] : "";
        if (args.Length > 0 && (args[0] == "--editor" || args[0] == "--sequence"))
        {
            kind = args[0].Substring(2);
            argument = args.Length > 1 ? args[1] : "";
        }
        UTF8Encoding utf8 = new UTF8Encoding(false);
        try
        {
            string text = kind == "askpass" ? argument : File.ReadAllText(argument, utf8);
            byte[] body = utf8.GetBytes(text);
            ServicePointManager.Expect100Continue = false;
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create(url);
            request.Method = "POST";
            request.Proxy = null;
            request.Timeout = Timeout.Infinite;
            request.ReadWriteTimeout = Timeout.Infinite;
            request.ContentType = "text/plain; charset=utf-8";
            request.ContentLength = body.Length;
            request.Headers["X-Harness-Helper-Token"] = token;
            request.Headers["X-Harness-Helper-Kind"] = kind;
            using (Stream stream = request.GetRequestStream()) stream.Write(body, 0, body.Length);
            using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
            using (Stream stream = response.GetResponseStream())
            using (MemoryStream answer = new MemoryStream())
            {
                stream.CopyTo(answer);
                byte[] bytes = answer.ToArray();
                int code;
                if (!int.TryParse(response.Headers["X-Harness-Exit"], out code)) code = 1;
                if (code != 0)
                {
                    using (Stream error = Console.OpenStandardError()) error.Write(bytes, 0, bytes.Length);
                    return code;
                }
                if (kind == "askpass")
                {
                    using (Stream output = Console.OpenStandardOutput())
                    {
                        output.Write(bytes, 0, bytes.Length);
                        output.WriteByte((byte)'\n');
                    }
                }
                else File.WriteAllBytes(argument, bytes);
                return 0;
            }
        }
        catch (WebException error)
        {
            HttpWebResponse response = error.Response as HttpWebResponse;
            if (response != null && response.StatusCode == HttpStatusCode.Forbidden) Console.Error.WriteLine("The Harness refused the git helper, because the Git operation of its token ended.");
            else Console.Error.WriteLine("The git helper cannot reach the Harness: " + error.Message);
            return 1;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("The git helper failed: " + error.Message);
            return 1;
        }
    }
}
