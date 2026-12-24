param([int]$Id)
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Linq; using System.Runtime.InteropServices; using System.Text;
public static class V {
 [StructLayout(LayoutKind.Sequential)] public struct M { public ulong Base, Alloc; public uint AllocProt, Pad; public ulong Size; public uint State, Prot, Type, Pad2; }
 [DllImport("kernel32")] static extern IntPtr OpenProcess(uint a, bool b, int c);
 [DllImport("kernel32")] static extern UIntPtr VirtualQueryEx(IntPtr h, UIntPtr a, out M m, UIntPtr n);
 [DllImport("psapi", CharSet=CharSet.Unicode)] static extern uint GetMappedFileNameW(IntPtr h, UIntPtr a, StringBuilder s, uint n);
 static string P(uint p){ switch(p&0xff){case 1:return "none";case 2:return "r";case 4:return "rw";case 8:return "wc";case 0x10:return "x";case 0x20:return "rx";case 0x40:return "rwx";case 0x80:return "xwc";default:return p.ToString("x");} }
 public static void Run(int id){ IntPtr h=OpenProcess(0x410,false,id); ulong a=0; M m; var sum=new SortedDictionary<string,double>(); var al=new Dictionary<ulong,double[]>(); var info=new Dictionary<ulong,string>(); int guard=0;
  while(VirtualQueryEx(h,(UIntPtr)a,out m,(UIntPtr)(uint)Marshal.SizeOf(typeof(M)))!=UIntPtr.Zero && a<0x7fffffff0000UL){ a=m.Base+m.Size; if(m.State==0x10000) continue; string t=m.Type==0x20000?"private":m.Type==0x40000?"mapped":"image"; bool g=(m.Prot&0x100)!=0; string k=(m.State==0x1000?"commit ":"reserve ")+t+" "+(m.State==0x1000?P(m.Prot)+(g?"+guard":""):""); double mb=m.Size/1048576.0; double c; sum.TryGetValue(k,out c); sum[k]=c+mb;
   double[] d; if(!al.TryGetValue(m.Alloc,out d)){ d=new double[4]; al[m.Alloc]=d; string n=t; if(t!="private"){ var sb=new StringBuilder(500); GetMappedFileNameW(h,(UIntPtr)m.Base,sb,500); n+=" "+sb.ToString().Split('\\').Last(); } info[m.Alloc]=n; }
   if(m.State==0x1000){ d[0]+=mb; if((m.Prot&0xf0)!=0 && t=="private") d[2]+=mb; if(t=="private"||((m.Prot&0xff)==4&&t=="image")||(m.Prot&0xff)==8||(m.Prot&0xff)==0x80) d[1]+=mb; } else d[3]+=mb; if(++guard>2000000) break; }
  foreach(var e in sum) Console.WriteLine("  {0,-26} {1,10:F1} MB", e.Key, e.Value);
  Console.WriteLine("  top allocations: charged / committed / exec / reserved-only MB");
  foreach(var e in al.OrderByDescending(x=>x.Value[1]).Take(22)) Console.WriteLine("  {0:x12} {1,8:F1} {2,8:F1} {3,8:F1} {4,10:F1}  {5}", e.Key, e.Value[1], e.Value[0], e.Value[2], e.Value[3], info[e.Key]);
  var small=al.Where(x=>x.Value[1]>0&&x.Value[1]<=1.01&&info[x.Key]=="private").ToList(); Console.WriteLine("  private allocations of 1 MB or less: {0}, {1:F1} MB", small.Count, small.Sum(x=>x.Value[1])); } }
'@
$p=Get-Process -Id $Id; "  commit {0:F1} MB, threads {1}" -f ($p.PrivateMemorySize64/1MB),$p.Threads.Count
[V]::Run($Id)
