"""Build the same controller as an ES module or a native library, without editing TinyMPC."""
import argparse, os, platform, shutil, subprocess, tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
parser=argparse.ArgumentParser()
parser.add_argument('tinympc',type=Path,help='TinyMPC-portable source directory at 3588f02')
parser.add_argument('--native',type=Path,help='build a shared library instead of WebAssembly')
parser.add_argument('--classic',action='store_true',help='native benchmark only: disable the portable fast path')
args=parser.parse_args()
if args.classic and not args.native:
    parser.error('--classic is reserved for native comparisons')
core=args.tinympc.resolve()
sources=[str(ROOT/'src/controller.cpp')]+[str(core/'src/tinympc'/(s+'.cpp')) for s in ['admm','tiny_api','rho_benchmark']]
flags=['-I'+str(core/'src'),'-I'+str(core/'include/Eigen'),'-DNDEBUG','-DTINYMPC_QUIET',
       '-DTINYMPC_SINGLE_THREADED','-DTINYMPC_MAX_ACTIVE=32']
if args.classic:
    flags.append('-DTINYMPC_CLASSIC_ONLY')
if args.native:
    dest=args.native.resolve()
    if platform.system()=='Windows':
        cmd=[os.environ.get('CXX','clang-cl'),'/nologo','/EHsc','/O2','/std:c++17','/LD','/MD',*flags,*sources,'/Fe:'+str(dest)]
    else:
        cmd=[os.environ.get('CXX','c++'),'-O3','-std=c++17','-fPIC','-shared',*flags,*sources,'-o',str(dest)]
else:
    compiler=shutil.which('em++')
    if not compiler: raise SystemExit('Activate emsdk before building (tested with 4.0.22)')
    cmd=[compiler,'-std=c++17','-O3','-flto','-sALLOW_MEMORY_GROWTH=1','-sSTACK_SIZE=1048576',
        '-sENVIRONMENT=web,worker,node','-sMODULARIZE=1','-sEXPORT_ES6=1',
        '-sEXPORTED_RUNTIME_METHODS=HEAPF64','-sFILESYSTEM=0','-sNO_EXIT_RUNTIME=1',
        '-sMALLOC=emmalloc','-sASSERTIONS=0','-DEIGEN_DONT_VECTORIZE',
        *flags,*sources,'-o',str(ROOT/'tinympc.mjs')]
with tempfile.TemporaryDirectory() as d:
    subprocess.run(cmd,cwd=d,check=True)

if not args.native:
    # Keep the generated module identical across OS line endings and release archives.
    mjs = ROOT / 'tinympc.mjs'
    mjs.write_bytes(mjs.read_bytes().replace(b'\r\n', b'\n'))
