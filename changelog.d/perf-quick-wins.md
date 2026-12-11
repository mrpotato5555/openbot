### Changed

- The agents' shared database uses the write-ahead log with normal sync, so a write no longer blocks readers and commits with fewer disk syncs.
- A Team WebRTC message is sent without a full UTF-8 copy just to measure its size.
