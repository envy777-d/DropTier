using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Windows.Forms;
using System.Drawing;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

class Launcher {
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] static extern IntPtr LoadLibrary(string name);
    public static byte[] Resource(string name){
        using(var s=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using(var m=new MemoryStream()){s.CopyTo(m);return m.ToArray();}
    }
    [STAThread] static void Main(){
        bool owner;
        #if TEST
        using(var mutex=new System.Threading.Mutex(true,"Local\\DropTierTest",out owner)){
#else
        using(var mutex=new System.Threading.Mutex(true,"Local\\DropTier1",out owner)){
#endif
            if(!owner){MessageBox.Show("DropTier уже открыт.");return;}
            SetProcessDPIAware();
            Application.EnableVisualStyles();
            try{
                string root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DropTier");
#if TEST
                root=Path.GetFullPath("testdata/"+Guid.NewGuid().ToString());
#endif
                Directory.CreateDirectory(root);
                string loader=Path.Combine(root,"WebView2Loader.dll");
                File.WriteAllBytes(loader,Resource("loader"));
                if(LoadLibrary(loader)==IntPtr.Zero) throw new Exception("Ошибка WebView2Loader");
                AppDomain.CurrentDomain.AssemblyResolve+=(s,e)=>{
                    var n=new AssemblyName(e.Name).Name;
                    return n=="Microsoft.Web.WebView2.Core"||n=="Microsoft.Web.WebView2.WinForms"?Assembly.Load(Resource(n)):null;
                };
                Run(root);
            }catch(Exception e){MessageBox.Show(e.Message,"DropTier");}
        }
    }
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    static void Run(string root){Application.Run(new Player(root));}
}
class Player:Form{
    const string url="https://droptier.invalid/";
    readonly HttpClient http=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseCookies=false}){Timeout=TimeSpan.FromSeconds(18),MaxResponseContentBufferSize=12000000};
    readonly WebView2 view=new WebView2();
    CoreWebView2Environment env;
    public Player(string root){
        Text="DropTier"; Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor=Color.FromArgb(15,15,19);StartPosition=FormStartPosition.CenterScreen;
        MinimumSize=new Size(760,560);Size=new Size(1260,880);
        view.Dock=DockStyle.Fill;view.DefaultBackgroundColor=BackColor;Controls.Add(view);
        Shown+=async delegate{
            try{
                ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
                env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(root,"Data"));
                await view.EnsureCoreWebView2Async(env);
                view.AllowExternalDrop=false;
                var w=view.CoreWebView2;
                w.Settings.AreDefaultContextMenusEnabled=false;w.Settings.AreDevToolsEnabled=false;
                w.Settings.AreBrowserAcceleratorKeysEnabled=false;w.Settings.IsPasswordAutosaveEnabled=false;
                w.Settings.IsGeneralAutofillEnabled=false;
                w.NavigationStarting+=(s,e)=>{e.Cancel=e.Uri!=url;};
                w.NewWindowRequested+=(s,e)=>{e.Handled=true;};
                w.AddWebResourceRequestedFilter(url+"*",CoreWebView2WebResourceContext.All);
                w.WebResourceRequested+=Request;
#if TEST
                w.WebMessageReceived+=async (s,e)=>{if(e.TryGetWebMessageAsString()=="home" || e.TryGetWebMessageAsString()=="board"){using(var file=File.Create(e.TryGetWebMessageAsString()+".png"))await w.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,file);}File.AppendAllText("check.log",e.TryGetWebMessageAsString()+"\n");if(e.TryGetWebMessageAsString()=="done")BeginInvoke(new Action(Close));};
#endif
                w.Navigate(url);
            }catch(Exception e){
#if TEST
                File.WriteAllText("check.log",e.ToString());
#else
                MessageBox.Show("Проверьте Microsoft Edge WebView2 Runtime.\n"+e.Message,"DropTier");
#endif
                Close();
            }
        };
    }
    async void Request(object sender,CoreWebView2WebResourceRequestedEventArgs e){
        var def=e.GetDeferral();
        try{
            var path=e.Request.Uri.Substring(url.Length);
            byte[] bytes;string mime;
            if(path==""||path=="app.js"||path=="style.css"){
                bytes=Launcher.Resource(path==""?"index.html":path);
                mime=path==""?"text/html":path=="app.js"?"text/javascript":"text/css";
            }else{
                var uri=new Uri(Uri.UnescapeDataString(path.Substring(1)));
                if(!path.StartsWith("~")||uri.Scheme!="https"||!uri.IsDefaultPort||uri.UserInfo!=""||
                    !(uri.Host=="api.deezer.com"||uri.Host.EndsWith(".dzcdn.net",StringComparison.Ordinal)))throw new Exception();
                bytes=await http.GetByteArrayAsync(uri);
                mime=uri.Host=="api.deezer.com"?"application/json":uri.AbsolutePath.EndsWith(".mp3")?"audio/mpeg":"image/jpeg";
            }
            e.Response=env.CreateWebResourceResponse(new MemoryStream(bytes),200,"OK","Content-Type: "+mime+"\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
        }catch{if(!IsDisposed)e.Response=env.CreateWebResourceResponse(null,502,"Unavailable","");}
        finally{if(!IsDisposed)def.Complete();}
    }
}
