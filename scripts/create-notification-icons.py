from pathlib import Path
import struct, zlib, math
def icon(name, color, segments):
 size=64; pixels=bytearray()
 for y in range(size):
  pixels.append(0)
  for x in range(size):
   if (x-31.5)**2+(y-31.5)**2 > 29**2: pixels.extend((0,0,0,0)); continue
   line=False
   for ax,ay,bx,by in segments:
    u=max(0,min(1,((x-ax)*(bx-ax)+(y-ay)*(by-ay))/((bx-ax)**2+(by-ay)**2)))
    if (x-ax-u*(bx-ax))**2+(y-ay-u*(by-ay))**2 < 2.8**2: line=True
   pixels.extend((255,255,255,255) if line else (*color,255))
 def chunk(kind,data): return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
 Path('src-tauri/icons/'+name+'.png').write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',size,size,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(bytes(pixels)))+chunk(b'IEND',b''))
icon('notification-ready',(34,160,85),[(17,32,27,42),(27,42,47,21)])
icon('notification-error',(215,48,62),[(22,22,42,42),(22,42,42,22)])
