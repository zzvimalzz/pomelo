# SPDX-License-Identifier: AGPL-3.0-or-later
# Python loads this at start when this folder is on PYTHONPATH. It refuses every attempt to reach the network and writes each one to the
# file named by POMELO_NETWORK_LOG, so a suite can show that Pomelo's helpers never try.
import os
import sys

_LOG = os.environ.get('POMELO_NETWORK_LOG')
_REFUSED = {'socket.connect', 'socket.getaddrinfo', 'socket.gethostbyname', 'socket.sendto', 'urllib.Request'}


def _refuse(event, args):
    if event not in _REFUSED:
        return
    if _LOG:
        with open(_LOG, 'a', encoding='utf-8') as log:
            log.write(f'{event} {args[:2]!r} in {os.path.basename(sys.argv[0])}\n')
    raise OSError(f'{event} refused: this run has no network')


sys.addaudithook(_refuse)
