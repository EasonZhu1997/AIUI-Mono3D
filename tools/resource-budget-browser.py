"""Optional offline OPFS check. Requires an installed Chromium 153 headless shell and Playwright."""
import base64
import json
import mmap
import os
from pathlib import Path
import re
import subprocess
import tempfile

from playwright.sync_api import sync_playwright


def fixture():
    script = """
      import {assetPage} from './examples/assets/demo.mjs'
      import {misaPack} from './examples/assets/misa.mjs'
      const pack=misaPack()
      const keys=pack.manifest.assets.filter(a=>['March','Jog'].includes(a.id))
        .flatMap(a=>a.chunks.slice(3).map(c=>c.sha256))
      console.log(JSON.stringify({html:assetPage(pack),
        chunks:Object.fromEntries(keys.map(k=>[k,pack.chunks.get(k).toString('base64')]))}))
    """
    return json.loads(subprocess.check_output(
        ['node', '--input-type=module', '-e', script], cwd=Path(__file__).resolve().parents[1]))


def exercise(context, sample):
    origin = 'https://mono3d.invalid/'
    chunks = sample['chunks']
    replies = {origin + 'chunks/' + name + '.bin': base64.b64decode(raw)
               for name, raw in chunks.items()}
    transfers, blocked, errors = [], [], []

    def respond(route):
        url = route.request.url
        if url == origin:
            route.fulfill(content_type='text/html; charset=utf-8', body=sample['html'])
        elif url in replies:
            transfers.append(url)
            route.fulfill(content_type='application/octet-stream', body=replies[url])
        else:
            blocked.append(url)
            route.abort()

    context.route('**/*', respond)
    page = context.pages[0]
    page.set_default_timeout(10000)
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(origin)
    assert not page.evaluate('navigator.onLine')
    assert 'HeadlessChrome/153.' in page.evaluate('navigator.userAgent')
    page.get_by_text('挥手 · 内置动作', exact=True).wait_for()
    page.select_option('select', 'identity')
    page.wait_for_selector('select:enabled')
    page.evaluate("""async key=>{
      const root=await navigator.storage.getDirectory()
      const dir=await root.getDirectoryHandle('mono3d-assets',{create:true})
      for(const name of ['notes','0'.repeat(64),key]){
        const writer=await (await dir.getFileHandle(name,{create:true})).createWritable()
        await writer.write(Uint8Array.of(7))
        await writer.close()
      }
    }""", next(iter(chunks)))

    for key, label in [('March', '踏步'), ('Jog', '慢跑')]:
        page.click('#' + key)
        page.get_by_text(label + ' · 就绪用时').wait_for()
    assert sorted(transfers) == sorted(replies)
    metrics = page.locator('#metrics').inner_text()
    assert '离线文件 188400 B' in metrics, metrics
    page.click('#pressure')
    page.get_by_text('临时缓存已释放').wait_for()
    page.check('input')
    page.click('#reopen')
    page.get_by_text('挥手 · 内置动作', exact=True).wait_for()
    page.click('#MarchJog')
    page.get_by_text('踏步＋慢跑 · 就绪用时').wait_for()
    offline = page.locator('#metrics').inner_text()
    assert '请求 0 次' in offline and '缓存命中 4 片' in offline, offline
    assert len(transfers) == 4
    files = page.evaluate("""async ()=>{
      const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle('mono3d-assets')
      const files={}
      for await(const name of dir.keys()){
        const f=await (await dir.getFileHandle(name)).getFile()
        const bytes=new Uint8Array(await f.arrayBuffer())
        files[name]=bytes.length===1?bytes[0]:bytes.length
      }
      return files
    }""")
    assert files == {'notes': 7, '0' * 64: 7, **{key: 47100 for key in chunks}}, files
    assert not blocked and not errors, (blocked, errors)
    print(json.dumps(dict(browser=page.evaluate('navigator.userAgent'), online=False,
                          routedObjects=len(transfers), unknownPreserved=2,
                          metrics=metrics, reopened=offline), ensure_ascii=False))


def main():
    executable = Path(os.environ['MONO3D_CHROMIUM_153']).resolve(strict=True)
    if executable.name != 'chrome-headless-shell':
        raise ValueError('Use an independent headless shell')
    with executable.open('rb') as handle, mmap.mmap(handle.fileno(), 0, access=mmap.ACCESS_READ) as binary:
        if not re.search(rb'\b153\.0\.\d{4}\.\d+\b', binary):
            raise ValueError('Expected Chromium 153')
    sample = fixture()
    flags = ['--disable-background-networking', '--disable-component-update', '--disable-sync',
             '--disable-domain-reliability', '--disable-default-apps', '--disable-extensions',
             '--no-pings', '--no-first-run', '--no-default-browser-check', '--metrics-recording-only',
             '--disable-client-side-phishing-detection', '--host-resolver-rules=MAP * ~NOTFOUND',
             '--disable-features=OptimizationHints,MediaRouter,AutofillServerCommunication']
    with tempfile.TemporaryDirectory() as profile, sync_playwright() as api:
        context = api.chromium.launch_persistent_context(
            profile, executable_path=str(executable), headless=True,
            offline=True, service_workers='block', args=flags)
        try:
            exercise(context, sample)
        finally:
            context.close()


if __name__ == '__main__':
    main()
