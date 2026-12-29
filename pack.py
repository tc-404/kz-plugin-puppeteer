"""打包插件产物为 zip（UTF-8 文件名，解压后顶层即插件目录）。

读取 package.json 的 version，把 dist/ 的构建产物打成
kz-plugin-puppeteer-v<version>.zip，顶层目录固定为 kz-plugin-puppeteer/，
全量 ZIP_DEFLATED 压缩（compresslevel=6）。

本地：build.bat 构建后自动调用本脚本。
GitHub：发布 Release 时由 .github/workflows/release.yml 自动执行并上传到 Release 附件区。
"""
import json
import os
import zipfile

root = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(root, "package.json"), encoding="utf-8") as f:
    version = json.load(f)["version"]
out = os.path.join(root, "kz-plugin-puppeteer-v" + version + ".zip")
src = os.path.join(root, "dist")
top = "kz-plugin-puppeteer"

if not os.path.isdir(src):
    raise SystemExit("dist/ 不存在：请先运行构建（npm run build / build.bat）")
if not os.path.isfile(os.path.join(src, "index.mjs")):
    raise SystemExit("dist/index.mjs 不存在：请先运行构建（npm run build / build.bat）")

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for dirpath, _dirs, files in os.walk(src):
        for name in files:
            full = os.path.join(dirpath, name)
            # 解压后顶层是插件目录 kz-plugin-puppeteer/，与宿主加载目录名保持一致
            rel = os.path.relpath(full, src).replace(os.sep, "/")
            arcname = top + "/" + rel
            zi = zipfile.ZipInfo.from_file(full, arcname)
            zi.compress_type = zipfile.ZIP_DEFLATED
            # 压缩级别由 ZipFile(compresslevel=6) 统一控制（Python 3.7+）。
            # 不设 zi.compress_level —— 该属性 Python 3.13 才有，CI 的 3.11 会 AttributeError。
            with open(full, "rb") as fh, zf.open(zi, "w") as dest:
                dest.write(fh.read())

size_mb = os.path.getsize(out) / 1024 / 1024
print("  %s / %.1f MB" % (os.path.basename(out), size_mb))
