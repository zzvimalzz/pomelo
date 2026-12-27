// SPDX-License-Identifier: AGPL-3.0-or-later
// Read one passphrase from standard input and return only the extracted bytes.
#include <cstdio>
#include <iostream>
#include <string>
#include "common.h"
#include "EmbData.h"
#include "Extractor.h"

Arguments Args;
Globals Globs;

int main() {
    try {
        std::string passphrase;
        std::getline(std::cin, passphrase, '\0');
        if (!std::cin.eof()) return 1;
        Args.Command.setValue(EXTRACT);
        Args.Verbosity.setValue(QUIET);
        Args.StgFn.setValue("/picture");
        Extractor reader(Args.StgFn.getValue(), passphrase);
        auto *found = reader.extract();
        if (!found->checksumOK()) return 1;
        const auto data = found->getData();
        return std::fwrite(data.data(), 1, data.size(), stdout) == data.size() ? 0 : 1;
    } catch (...) {
        return 1;
    }
}
