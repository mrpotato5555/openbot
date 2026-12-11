### Changed

- A Team API client now gets one sync read for a subscription instead of one per event, and a queued read merges the changes that arrive while it waits.
