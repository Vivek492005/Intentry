# Social preview image

`og.html` is the source of `site/og.png` (1200 × 630), the image link previews show.
To rebuild it on Windows (any Chromium works the same way):

```powershell
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless --disable-gpu --hide-scrollbars --window-size=1200,630 --screenshot="$PWD\site\og.png" "$PWD\scripts\og\og.html"
```
