#!/usr/bin/env python3
"""Export FarView assets from docs/images/logo1.svg. Requires Pillow.

The original two rounded rectangles remain the source of the mark geometry.
Run `node scripts/generate-assets.mjs` after editing the approved source.
"""
from pathlib import Path
import xml.etree.ElementTree as ET
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FOREST, TEAL, MINT, WHITE, BG = '#142D2B', '#327D70', '#BCE2D4', '#FFFFFF', '#F5F7F4'
rects = ET.parse(ROOT / 'docs/images/logo1.svg').getroot().findall('{http://www.w3.org/2000/svg}rect')
S = 3

def canvas(w, h, background):
    return Image.new('RGBA', (w*S, h*S), background)

def mark(image, x, y, size, light=False):
    draw = ImageDraw.Draw(image)
    scale = size / 82
    for r, color in zip(rects, [WHITE, MINT] if light else [FOREST, TEAL]):
        rx, ry = float(r.get('x')), float(r.get('y'))
        w, h, radius, stroke = (float(r.get(k)) for k in ['width', 'height', 'rx', 'stroke-width'])
        # Pillow draws a stroke inside the box; extend the source centreline by half its width.
        bounds = [(x+(rx-39-stroke/2)*scale)*S, (y+(ry-19-stroke/2)*scale)*S,
                  (x+(rx-39+w+stroke/2)*scale)*S, (y+(ry-19+h+stroke/2)*scale)*S]
        draw.rounded_rectangle(bounds, radius=(radius+stroke/2)*scale*S,
                               outline=color, width=max(1, round(stroke*scale*S)))

def text(image, xy, value, size, color=FOREST, weight=600):
    font = ImageFont.truetype(str(ROOT/'docs/brand/Manrope.ttf'), size*S)
    try: font.set_variation_by_axes([weight])
    except (OSError, AttributeError): pass
    ImageDraw.Draw(image).text((xy[0]*S, xy[1]*S), value, font=font, fill=color)

def save(image, path):
    target=ROOT/path;target.parent.mkdir(parents=True,exist_ok=True)
    image.resize((image.width//S,image.height//S), Image.Resampling.LANCZOS).save(target)
    print(path)

for size,path in [(1024,'assets/icon.png'),(512,'docs/store/icon-512.png'),(64,'assets/favicon.png'),(64,'site/assets/favicon.png')]:
    image=canvas(size,size,FOREST);mark(image,size*.19,size*.19,size*.62,True);save(image,path)
image=canvas(1024,1024,(0,0,0,0));mark(image,256,256,512,True);save(image,'assets/adaptive-icon.png')
for light,path in [(True,'assets/mark-light.png'),(False,'assets/mark-dark.png'),(True,'assets/eye.png'),(False,'assets/eye-dark.png')]:
    image=canvas(512,512,(0,0,0,0));mark(image,16,16,480,light);save(image,path)
image=canvas(420,420,(0,0,0,0));mark(image,100,100,220,True);save(image,'assets/splash-mark.png')
image=canvas(1284,2778,FOREST);mark(image,492,1199,300,True);save(image,'assets/splash.png')
for width,height,path in [(1024,500,'docs/store/feature-graphic.png'),(1200,630,'site/assets/social-card.png')]:
    image=canvas(width,height,BG)
    mark(image,65,55,46);text(image,(128,51),'FarView',35)
    text(image,(65,height*.35),'Two phones.',62)
    text(image,(65,height*.35+77),'One connection.',62)
    text(image,(68,height-75),'A second life for your spare Android phone.',21,TEAL,500)
    d=ImageDraw.Draw(image)
    x=width-330;y=height/2-135
    for dx,dy in [(0,0),(115,65)]:
        b=[(x+dx)*S,(y+dy)*S,(x+dx+150)*S,(y+dy+225)*S]
        d.rounded_rectangle(b,radius=27*S,outline=FOREST if dx==0 else TEAL,width=10*S)
    save(image,path)
print('Brand exports complete. Fonts: SIL OFL; see site/assets/manrope-OFL.txt.')
