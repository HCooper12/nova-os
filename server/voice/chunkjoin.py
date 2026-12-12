"""Join Kokoro's audio chunks into one flat track.

Kept apart from sidecar.py, which loads the voice model when imported, so a
test can check the join with nothing else running (server/test/ttsChunkJoin
.test.js runs it with the sidecar's own Python).

ONE FLAT TRACK (13 Dec 2026). Each chunk comes back shaped (1, n), so
joining them as they were demanded every chunk be the same length: any line
Kokoro split in two (a newline, or past its length limit) failed with "the
array at index 0 has size 39000 and the array at index 1 has size 32400",
and the sentence went unspoken. Fourteen in the log from 30 Oct to 2 Dec.
Flattened first, chunks of any length join end to end.
"""

import numpy as np


def join_chunks(chunks):
    if not chunks:
        raise ValueError("no audio produced")
    return np.concatenate([np.ravel(np.asarray(c)) for c in chunks])
