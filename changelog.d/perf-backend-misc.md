### Changed

- The shared database host reuses its compiled SQL and a WAL checkpoint reuses one connection.
- A provider session lookup by external id uses its index.
- Pi reads its stdout without copying the rest of the buffer for each line.
