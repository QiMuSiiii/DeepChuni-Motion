"""Build the four audited V4-R1 Hybrid release assets. Python 3.11+, stdlib only.
Run after node tools/prepare-v4-charts.mjs. No network or uploads.
"""
import gzip
import hashlib
import io
import json
import pickletools
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / 'output'
TARGET = ROOT / 'v4-release'
PREFIX = 'DeepChuni-V4-R1-Hybrid-'
DATA = 'v4_r1_hybrid/'
MODEL = 'e69c4d81a588a6a5a0ae383ba3cd5745274f6e25936b79de941c2dedd1e4d1c0'
KEYS = {'3-2', '710-3', '317-3'}
# Pins cover only the reviewed snapshot. Never sweep a directory into a release.
PINS = {
    'v4_r1/sources.json': '6f7abe35e15219caf396dcc570f83d24758d7d5e2a7a077b942ef330073c6024',
    'v4_r1/predictions.json': '03459e396205df5cccb9235c90ed2a5ced057e10070feba80f7bc1a25698bd69',
    DATA+'manifest.json': '1d908630b5a1592f47457398c755ad6efd55d8b3aa9c341bfabacc5a784033a4',
    DATA+'metrics.json': 'f4613815e2743ee3d72620f3da1147e80b4fa0a4c9d345986aeec3b20e5a4d57',
    DATA+'predictions.json': 'b5aae886d979b8ba42bcf98e72568c00480383c9bd9d9f468fbfa6b658229050',
    DATA+'3-2.teacher.json': 'a63ea8db3628e71712f7b7e0a3a03c336c47e8eea3a5eb98ad9565749b40313b',
    DATA+'710-3.teacher.json': '95e7aa01f17f039412ec22bacd8a61bd172c5d83329248f1f649779da1b10436',
    DATA+'317-3.teacher.json': '07a674b6fd3787d7995a949ad8e083e0e9b4b4f8c138c870afa103669e241e6c',
    'v4-release-build/v4_charts/index.json': '9fe0b31c3ffc6c90a2ff2586f728e26fd1f6f804d88ff66838589fd8c4bd98a8',
}
PRIVATE = re.compile(rb'(?i)[a-z]:[/\\]|https?://|file:|data:|/users/|/home/|/content/|appdata|'
                     rb'private.key|bearer |password\W|api.key|authorization\W|token\W|:secret|'
                     rb'(?:github_pat_|gh[pousr]_|sk-)[a-z0-9_-]{16,}')
COMMAND = re.compile(rb'(?: *(?:tap|air|slide|hold|flick|airhold|crush|airslide|bpm|beat|'
                     rb'speed(?::[0-9]+)?|sla|scroll) [a-z0-9 :./~>\-]+)?')


def check(ok, message):
    if not ok:
        raise ValueError(message)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def compact(obj):
    return json.dumps(obj, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def read(name, pin=None):
    path = ROOT / name
    check(path.resolve().is_relative_to(ROOT.resolve()) and not path.is_symlink(), name)
    raw = path.read_bytes()
    check(digest(raw) == (pin or PINS[name]), 'Snapshot changed: '+name)
    if name.endswith('.json'):
        check(not PRIVATE.search(raw), 'Private metadata in '+name)
        json.loads(raw)
    return raw


def check_text(raw, key):
    check(0 < len(raw) <= 4194304 and not PRIVATE.search(raw), key)
    check(all(COMMAND.fullmatch(line) for line in raw.splitlines()), 'Unexpected command '+key)


def model_files():
    files = {DATA+name: read(DATA+name) for name in ['manifest.json', 'metrics.json']}
    metrics = json.loads(files[DATA+'metrics.json'])
    manifest = json.loads(files[DATA+'manifest.json'])
    check(metrics['weights'] == MODEL and metrics['params'] == 224919, 'Unexpected model')
    check(set(manifest['sources']) == KEYS and metrics['data'] == manifest['sha256'], 'Sources')
    check(set(manifest['protectedFiles']) == {k+'.label.json' for k in KEYS}, 'Label scope')
    raw = files[DATA+'hybrid.pt'] = read(DATA+'hybrid.pt', MODEL)
    # Inspect a pinned PyTorch archive without unpickling any state.
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        check(z.testzip() is None and all(re.fullmatch(
            r'hybrid/(?:data[.]pkl|[.]format_version|[.]storage_alignment|byteorder|'
            r'data/[0-9]+|version|[.]data/serialization_id)', f) for f in z.namelist()), 'Weight members')
        body = z.read('hybrid/data.pkl')
        check(not PRIVATE.search(body), 'Weight metadata')
        names = {arg for op, arg, _ in pickletools.genops(body) if op.name == 'GLOBAL'}
        check(names == {'collections OrderedDict', 'torch._utils _rebuild_tensor_v2',
                        'torch FloatStorage'}, 'Unexpected model types')
    return files, manifest


def annotations(manifest):
    files = {}
    for key in sorted(KEYS):
        name = key+'.label.json'
        ref = manifest['sources'][key]
        raw = files['v4_examples/'+name] = read('labels/'+name, ref['hash'])
        doc = json.loads(raw)
        check(doc['chart']['chartKey'] == key and doc['chart']['geometrySha256'] == ref['geometry'], key)
        check(all(not n.get('comment') and not n['solverBaseline'].get('comment')
                  for n in doc['notes']), 'Comments '+key)
        check(sum(n['verified'] for n in doc['notes']) == ref['manual'], key)
        if 'chartText' in doc:
            check_text(doc['chartText'].encode(), key)
        files[DATA+key+'.teacher.json'] = read(DATA+key+'.teacher.json')
    files[DATA+'hybrid.json'] = read(DATA+'hybrid.json', manifest['sha256'])
    dataset = json.loads(files[DATA+'hybrid.json'])
    check(set(dataset['train']) == KEYS and set(dataset['stress']) == set(manifest['stress']), 'Split')
    check('1014-3' not in dataset['stress'] and {p[0] for p in dataset['plan']} == KEYS, 'Excluded trial')
    files[DATA+'predictions.json'] = read(DATA+'predictions.json')
    # Keep old inputs out of the public experiment. Only the held-out comparison
    # is necessary. No historical in-fill on saved originals is distributed.
    files['v4_r1/sources.json'] = read('v4_r1/sources.json')
    files['v4_r1/predictions.json'] = compact({'oof': json.loads(read('v4_r1/predictions.json'))['oof']})
    files['v4_r1/training.json'] = compact({'plan': dataset['plan']})
    return files


def library():
    idx = json.loads((ROOT/'v4_library/index.json').read_bytes())
    idx.pop('seconds', None)
    raw = compact(idx)
    check(digest(raw) == 'd059600cb2e3aa4feaddd21eb7829a16aa3a58f614b2db994536ef18a41a8024', 'Index')
    check(idx['weights'] == MODEL and idx['errors'] == 0 and
          set(idx['excluded']) == KEYS and len(idx['entries']) == idx['ready'] == 3639, 'Coverage')
    files = {'v4_library/index.json': raw}
    total = 0
    edits = 0
    allowed = {'join','press','sweep','palm','beat','flick','palm_flick','air_wave','air_hold','glide'}
    for key, record in idx['entries'].items():
        check(key not in KEYS and re.fullmatch(r'[0-9]{1,6}-[234]', key), key)
        name = f'v4_library/{MODEL}/{key}.json.gz'
        data = files[name] = read(name, record['hash'])
        obj = json.loads(gzip.decompress(data))
        fields = {'chartKey','songId','diff','geometrySha256','chartTextSha256'}
        check(set(obj) == fields | {'model','weights','rows'} and
              all(obj[k] == record[k] for k in fields) and obj['model'] == 'v4_r1_hybrid'
              and obj['weights'] == MODEL and obj['chartKey'] == key, key)
        check(len(obj['rows']) == record['count'], key)
        count = 0
        for hand, action, fingers, gate, probability in obj['rows']:
            check(hand in ('L','R','BOTH') and action in allowed and
                  re.fullmatch('[1-5]{1,5}', fingers) and 0 <= gate <= 1 and 0 <= probability <= 1, key)
            count += gate < .5
        check(count == record['edits'], key)
        edits += count
        total += len(obj['rows'])
    check(total == idx['notes'] == 3637301 and edits == idx['changed'] == 1968352, 'Node totals')
    return files, idx


def charts(index, manifest):
    raw = read('v4-release-build/v4_charts/index.json')
    blob = (ROOT/'v4-release-build/v4_charts/charts.bin').read_bytes()
    meta = json.loads(raw)
    check(meta['version'] == 'chart-text-v1' and len(meta['rows']) == 3625, 'Chart scope')
    pos = 0
    for row in meta['rows']:
        key = str(row['id'])+'-'+str(row['d'])
        ref = index['entries'].get(key) or manifest['protectedFiles'][key+'.label.json']
        check(pos == row['offset'] and row['d'] in [2,3,4] and
              ref['geometrySha256'] == row['geometrySha256'], key)
        text = gzip.decompress(blob[pos:pos+row['length']])
        check(digest(text) == row['chartTextSha256'] == ref['chartTextSha256'], key)
        check_text(text, key)
        pos += row['length']
    check(pos == len(blob), 'Chart archive contains trailing bytes')
    return {'v4_charts/index.json':raw, 'v4_charts/charts.bin':blob}


def archive(kind, files):
    dest = TARGET/(PREFIX+kind+'.zip')
    tmp = dest.with_suffix('.part')
    with zipfile.ZipFile(tmp, 'w') as z:
        for name, data in sorted(files.items()):
            check(re.fullmatch('[A-Za-z0-9_./-]+', name) and '..' not in name and
                  not name.startswith(('labels/', '/')), 'Bad zip entry')
            info = zipfile.ZipInfo('output/'+name, date_time=(1980,1,1,0,0,0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            compress = zipfile.ZIP_DEFLATED if name.endswith('.json') else zipfile.ZIP_STORED
            z.writestr(info, data, compress_type=compress)
    with zipfile.ZipFile(tmp) as z:
        check(len(z.namelist()) == len(files) and
              all(z.read('output/'+name) == data for name,data in files.items()), 'Bad zip')
    tmp.replace(dest)
    print(dest.name, len(files), dest.stat().st_size, flush=True)
    return digest(dest.read_bytes())+'  '+dest.name+'\n'


if __name__ == '__main__':
    TARGET.mkdir(exist_ok=True)
    weights, manifest = model_files()
    examples = annotations(manifest)
    packets, index = library()
    supplement = charts(index, manifest)
    sums = ''.join(archive(kind, data) for kind, data in [
        ('annotations', examples), ('charts', supplement), ('prefill', packets), ('weights', weights)])
    (TARGET/'SHA256SUMS.txt').write_bytes(sums.encode('ascii'))
