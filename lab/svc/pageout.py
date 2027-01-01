"""pageout.py PID...: ask the kernel to take every page of these processes it can (MADV_PAGEOUT), wherever the page is charged. Root."""
import ctypes, os, re, sys
libc = ctypes.CDLL(None, use_errno=True)
class V(ctypes.Structure): _fields_ = [('b', ctypes.c_void_p), ('l', ctypes.c_size_t)]
for p in sys.argv[1:]:
    fd = os.pidfd_open(int(p)); ok = bad = 0
    for l in open(f'/proc/{p}/maps'):
        m = re.match(r'([0-9a-f]+)-([0-9a-f]+) (\S+) \S+ \S+ \S+\s*(.*)', l)
        if m[3].startswith('---') or m[4].startswith(('[v', '[sig')): continue
        a, z = int(m[1], 16), int(m[2], 16)
        while a < z:
            v = V(a, min(z - a, 1 << 30)); r = libc.syscall(440, fd, ctypes.byref(v), ctypes.c_ulong(1), 21, 0)
            if r <= 0: bad += 1; break
            ok += 1; a += r
    print(p, 'asked', ok, 'refused', bad)
