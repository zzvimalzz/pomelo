# SPDX-License-Identifier: AGPL-3.0-or-later
"""Build the steghide extractor from stegseek and its static libraries for WASI."""
import os
import pathlib
import re
import subprocess

HERE = pathlib.Path(__file__).resolve().parent
SOURCES = {
    "stegseek": ("https://codeload.github.com/RickdeJager/stegseek/tar.gz/refs/tags/v0.6", "66cdd8e4e4b815d7fe368843e7df2f0416af0304df35e4f22db9f16c7ae6c771"),
    "jpeg": ("https://codeload.github.com/libjpeg-turbo/libjpeg-turbo/tar.gz/refs/tags/3.1.3", "3a13a5ba767dc8264bc40b185e41368a80d5d5f945944d1dbaa4b2fb0099f4e5"),
    "mcrypt": ("https://deb.debian.org/debian/pool/main/libm/libmcrypt/libmcrypt_2.5.8.orig.tar.gz", "e4eb6c074bbab168ac47b947c195ff8cef9d51a211cdd18ca9c9ef34d27a373e"),
    "mhash": ("https://deb.debian.org/debian/pool/main/m/mhash/mhash_0.9.9.9.orig.tar.gz", "73991e9e54bb392484a510943d4c5d395462181cc4abe53f863edec13c335403"),
    "zlib": ("https://deb.debian.org/debian/pool/main/z/zlib/zlib_1.3.dfsg+really1.3.1.orig.tar.gz", "60dd315c07f616887caa029408308a018ace66e3d142726a97db164b3b8f69fb"),
}


def compile_jpeg(folder, cc):
    src = folder / "src"
    values = {"JPEG_LIB_VERSION": "62", "VERSION": "3.1.3", "LIBJPEG_TURBO_VERSION_NUMBER": "3001003",
              "BUILD": "WASI", "HIDDEN": '__attribute__((visibility("hidden")))', "INLINE": "inline",
              "THREAD_LOCAL": "", "CMAKE_PROJECT_NAME": "libjpeg-turbo", "SIZE_T": "4", "COPYRIGHT_YEAR": "2025"}
    for name in ("jconfig.h", "jconfigint.h", "jversion.h"):
        text = (src / (name + ".in")).read_text()
        for key, value in values.items():
            text = text.replace("@" + key + "@", value)
        text = re.sub(r"#cmakedefine ([CD]_ARITH_CODING_SUPPORTED|HAVE_BUILTIN_CTZL).*", r"#define \1 1", text)
        (folder / name).write_text(re.sub(r"#cmakedefine.*", "", text))
    listed = (folder / "CMakeLists.txt").read_text().split("set(JPEG_SOURCES ", 1)[1].split(")", 1)[0]
    files = re.findall(r"src/[\w/-]+\.c", listed) + ["src/jaricom.c", "src/jcarith.c", "src/jdarith.c", "src/jpeg_nbits.c"]
    subprocess.run([cc, "-O2", "-I.", "-Isrc", "-c", *dict.fromkeys(files)], cwd=folder, check=True)


def configure(folder, sdk):
    flags = "-O2 -std=gnu89 -Wno-implicit-function-declaration -Wno-implicit-int -Wno-int-conversion -Wno-incompatible-pointer-types"
    env = dict(os.environ, CC=str(sdk / "clang"), AR=str(sdk / "llvm-ar"), RANLIB=str(sdk / "llvm-ranlib"),
               NM=str(sdk / "llvm-nm"), CFLAGS=flags, ac_cv_sizeof_unsigned_long_int="4", ac_cv_sizeof_unsigned_int="4",
               ac_cv_sizeof_unsigned_short_int="2", ac_cv_sizeof_unsigned_char="1",
               ac_cv_func_malloc_0_nonnull="yes", ac_cv_func_realloc_0_nonnull="yes")
    subprocess.run(["./configure", "--host=i686-linux", "--disable-shared", "--enable-static", "--disable-posix-threads"],
                   cwd=folder, env=env, check=True, stdout=subprocess.DEVNULL)
    subprocess.run(["make", "-C", "lib" if (folder / "include/mhash.h").exists() else ".", "-j3", "CFLAGS=" + flags + " -include stdio.h"],
                   cwd=folder, env=env, check=True, stdout=subprocess.DEVNULL)


def build(work, sdk, fetch, patch):
    source, jpeg, crypt, hashes, zlib = (fetch(name, work) for name in ("stegseek", "jpeg", "mcrypt", "mhash", "zlib"))
    patch(crypt, "mcrypt.patch")
    configure(hashes, sdk)
    configure(crypt, sdk)
    compile_jpeg(jpeg, sdk / "clang")
    subprocess.run([sdk / "clang", "-O2", "-c", "adler32.c", "crc32.c", "inflate.c", "inffast.c", "inftrees.c", "zutil.c", "uncompr.c"],
                   cwd=zlib, check=True)
    src = source / "src"
    inputs = [path for path in sorted(src.glob("*.cc")) if not path.stem.endswith("Cracker") and
              path.stem not in ("main", "Session", "Arguments", "Embedder")]
    includes = [src, jpeg, jpeg / "src", hashes / "include", crypt / "include", zlib]
    module = work / "extract.wasm"
    subprocess.run([sdk / "clang++", "-O2", "-std=c++14", "-fwasm-exceptions", "-mllvm", "-wasm-use-legacy-eh=false",
                    f"-ffile-prefix-map={work}=.", "-D_Bool=bool", "-Wno-deprecated-declarations", *["-I" + str(folder) for folder in includes], HERE / "extract.cc", *inputs,
                    crypt / "lib/.libs/libmcrypt.a", hashes / "lib/.libs/libmhash.a", *sorted(jpeg.glob("*.o")), *sorted(zlib.glob("*.o")),
                    "-lunwind", "-lsetjmp", "-Wl,-z,stack-size=1048576", "-o", module], check=True)
    licences = {"stegseek": source, "libmcrypt": crypt, "mhash": hashes, "libjpeg-turbo": jpeg}
    return module.read_bytes(), licences, (zlib / "README").read_bytes()
