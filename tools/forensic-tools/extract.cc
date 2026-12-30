// SPDX-License-Identifier: AGPL-3.0-or-later
// Reads one passphrase from standard input and gives the file that steghide hid in /picture: its name, how it was encrypted, or nothing, and 1 when it
// was packed, each with a zero after it, and then its bytes.
#include <cstdint>
#include <cstdio>
#include <iostream>
#include <string>
#include "common.h"
#include "EmbData.h"
#include "Extractor.h"

Arguments Args;
Globals Globs;

// stegseek counts the bytes of a BMP in 32 bits, and one that claims more than there are would be written past its memory.
static bool holdsItsPixels(const char *path) {
    std::FILE *file = std::fopen(path, "rb");
    if (!file) return false;
    unsigned char head[30] = {};
    const bool bmp = std::fread(head, 1, sizeof head, file) == sizeof head && head[0] == 'B' && head[1] == 'M';
    std::fseek(file, 0, SEEK_END);
    const uint64_t size = std::ftell(file);
    std::fclose(file);
    if (!bmp) return true;
    const auto number = [&head](int at, int bytes) { uint64_t all = 0; while (bytes--) all = all << 8 | head[at + bytes]; return all; };
    const bool old = number(14, 4) == 12;
    const uint64_t width = old ? number(18, 2) : number(18, 4), height = old ? number(20, 2) : number(22, 4), bits = number(old ? 24 : 28, 2);
    return width && height && (width * bits + 7) / 8 <= size / height;
}

int main() {
    try {
        std::string passphrase;
        std::getline(std::cin, passphrase, '\0');
        if (!std::cin.eof() || !holdsItsPixels("/picture")) return 1;
        Args.Command.setValue(EXTRACT);
        Args.Verbosity.setValue(QUIET);
        Args.StgFn.setValue("/picture");
        Extractor reader(Args.StgFn.getValue(), passphrase);
        auto *found = reader.extract();
        if (!found->checksumOK()) return 1;
        const auto data = found->getData();
        const bool locked = found->getEncAlgo().getIntegerRep() != EncryptionAlgorithm::NONE;
        std::string out = found->getFileName() + '\0' + (locked ? found->getEncAlgo().getStringRep() : "") + '\0' + (found->getCompression() ? "1" : "") + '\0';
        out.append(data.begin(), data.end());
        return std::fwrite(out.data(), 1, out.size(), stdout) == out.size() ? 0 : 1;
    } catch (...) {
        return 1;
    }
}
