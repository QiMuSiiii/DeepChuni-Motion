"""Combine an exact source commit with the four reviewed V4 release ZIPs.

Usage: python -B tools/pack-v4-full.py --commit HEAD [--check]
No checkout, code execution from the ZIPs, uploads or working-tree discovery.
"""
import argparse
import hashlib
import io
import json
import re
import stat
import subprocess
import tempfile
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / 'output' / 'v4-release'
BUNDLE = 'DeepChuni-V4-R1-Hybrid'
FULL = BUNDLE + '-full.zip'
PARTS = ('annotations', 'charts', 'prefill', 'weights')
CHECKSUMS = 'SHA256SUMS.txt'
MODEL = 'e69c4d81a588a6a5a0ae383ba3cd5745274f6e25936b79de941c2dedd1e4d1c0'
CHARTS = {'3-2', '317-3', '710-3'}
REQUIRED = {'Start-Labeler.cmd', 'README.md', 'V4-RELEASE.md', 'LICENSE', 'NOTICE.md',
            'tools/start-v4.mjs', 'tools/import-v4-examples.mjs', 'tools/labeler-server.mjs',
            'tools/offline-charts.mjs', 'labeler/index.html', 'labeler/app.mjs',
            'labeler/ui/mobile.mjs', 'training/hybrid.py', 'training/r1.py',
            'training/README.md', 'data/catalog.js', 'package.json'}


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def git(*args):
    return subprocess.check_output(['git', '-C', str(ROOT), *args])


def commit_id(ref):
    result = git('rev-parse', '--verify', '--end-of-options', ref+'^{commit}').decode('ascii').strip()
    check(re.fullmatch('[a-f0-9]{40,64}', result), 'Expected a Git commit')
    return result


def member(name):
    # Make collisions on case-insensitive Windows filesystems fail before publication.
    check(re.fullmatch(r'[\w./-]+', name, flags=re.ASCII), 'Unsafe path: '+name)
    for part in name.split('/'):
        check(part and not part.endswith('.') and not re.fullmatch(
            r'(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])', part.split('.')[0], re.IGNORECASE),
            'Unsafe path: '+name)


def read_zip(raw):
    files = {}
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        for item in z.infolist():
            if item.is_dir():
                continue
            name = item.filename
            member(name)
            check(name not in files and not stat.S_ISLNK(item.external_attr >> 16),
                  'Duplicate or linked file: '+name)
            files[name] = z.read(item)  # Validate CRC while reading.
    return files


def source(commit):
    files = read_zip(git('archive', '--format=zip', commit))
    check(REQUIRED <= files.keys(), 'Commit missing release files: '+str(sorted(REQUIRED-files.keys())))
    for name in files:
        check(not name.startswith(('output/', 'labeler/local-v4/', 'node_modules/', '.git/')),
              'Private or generated path in commit: '+name)
        check(name in {'LICENSE', '.gitattributes', '.gitignore', 'Start-Labeler.cmd'} or
              name.endswith(('.md', '.html', '.css', '.js', '.mjs', '.json', '.py')),
              'Unexpected source asset: '+name)
    return files


def expected_parts():
    prefix = 'output/v4_r1_hybrid/'
    return {
        'annotations': {
            *(f'output/v4_examples/{k}.label.json' for k in CHARTS),
            *(prefix+k+'.teacher.json' for k in CHARTS),
            prefix+'hybrid.json', prefix+'predictions.json',
            'output/v4_r1/sources.json', 'output/v4_r1/predictions.json', 'output/v4_r1/training.json',
        },
        'charts': {'output/v4_charts/index.json', 'output/v4_charts/charts.bin'},
        'weights': {prefix+'metrics.json', prefix+'manifest.json', prefix+'hybrid.pt'},
    }


def assets():
    expected = {BUNDLE+'-'+p+'.zip' for p in PARTS}
    checks = {}
    for line in (TARGET/CHECKSUMS).read_text('ascii').splitlines():
        checksum, sep, name = line.partition('  ')
        check(sep and re.fullmatch('[0-9a-f]{64}', checksum) and name not in checks,
              'Invalid SHA256SUMS.txt')
        checks[name] = checksum
    checks.pop(FULL, None)
    check(checks.keys() == expected, 'Expected checksums for all four component ZIPs')
    allowed = expected_parts()
    files = {}
    for part in PARTS:
        name = BUNDLE+'-'+part+'.zip'
        path = TARGET/name
        check(not path.is_symlink() and path.is_file(), 'Missing or linked asset: '+name)
        raw = path.read_bytes()
        check(digest(raw) == checks[name], 'SHA-256 mismatch: '+name)
        data = read_zip(raw)
        if part == 'prefill':
            key = 'output/v4_library/index.json'
            index = json.loads(data[key])
            check(index['weights'] == MODEL and set(index['excluded']) == CHARTS and
                  len(index['entries']) == index['ready'] == 3639 and not index['errors'],
                  'Mismatched prefill index')
            allowed[part] = {key}
            for chart, record in index['entries'].items():
                check(chart not in CHARTS and re.fullmatch(r'[1-9]\d{0,5}-[234]', chart), chart)
                path = f'output/v4_library/{MODEL}/{chart}.json.gz'
                check(digest(data[path]) == record['hash'], 'Prefill mismatch: '+chart)
                allowed[part].add(path)
        check(allowed[part] == data.keys() and not files.keys() & data.keys(),
              'Unexpected or duplicated files: '+name)
        files.update(data)
    prefix = 'output/v4_r1_hybrid/'
    manifest = json.loads(files[prefix+'manifest.json'])
    check(digest(files[prefix+'hybrid.pt']) == MODEL and set(manifest['sources']) == CHARTS and
          digest(files[prefix+'hybrid.json']) == manifest['sha256'], 'Model or training input mismatch')
    for key in CHARTS:
        check(digest(files['output/v4_examples/'+key+'.label.json']) == manifest['sources'][key]['hash'],
              'Mismatched annotation: '+key)
    return files, checks


def package(commit, files, checks):
    # Deterministic timestamps and ordering. Never overwrite a real file until
    # the combined archive has passed member-by-member content verification.
    with tempfile.TemporaryDirectory(dir=TARGET) as staging:
        tmp = Path(staging)/FULL
        with zipfile.ZipFile(tmp, 'w') as z:
            z.comment = commit.encode('ascii')
            for name, data in sorted(files.items()):
                info = zipfile.ZipInfo(BUNDLE+'/'+name)
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                method = zipfile.ZIP_STORED if name.endswith(('.gz', '.bin')) else zipfile.ZIP_DEFLATED
                z.writestr(info, data, compress_type=method)
        with zipfile.ZipFile(tmp) as z:
            check(z.comment == commit.encode('ascii') and len(z.infolist()) == len(files) and
                  all(z.read(BUNDLE+'/'+name) == data for name, data in files.items()),
                  'Full release archive verification failed')
        checks[FULL] = digest(tmp.read_bytes())
        sums = Path(staging)/CHECKSUMS
        sums.write_bytes(''.join(f'{h}  {name}\n' for name, h in checks.items()).encode('ascii'))
        tmp.replace(TARGET/FULL)
        sums.replace(TARGET/CHECKSUMS)
    print(FULL, (TARGET/FULL).stat().st_size, checks[FULL])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ref', nargs='?', help='Git commit, tag or HEAD')
    parser.add_argument('--commit', help='Git commit, tag or HEAD')
    parser.add_argument('--check', action='store_true', help='Check inputs without creating a package')
    args = parser.parse_args()
    if bool(args.ref) == bool(args.commit):
        parser.error('Specify one release commit, either positional or via --commit')
    commit = commit_id(args.commit or args.ref)
    files = source(commit)
    extra, checks = assets()
    check(not files.keys() & extra.keys(), 'Source and data paths overlap')
    files.update(extra)
    check(len(files) == len({name.lower() for name in files}), 'Case-insensitive path collision')
    print('Verified source', commit, 'and four release assets,', len(files), 'files')
    if not args.check:
        package(commit, files, checks)


if __name__ == '__main__':
    main()
