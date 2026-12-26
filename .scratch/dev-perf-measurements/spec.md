# Batch staged typography reads

On Windows at 696e8632cb, checking 50 staged utility files started 50 separate Git readers. The S0 prototype saved time on that step but added overhead for one file and imposed a combined buffer limit. Only multi-file staged typography reads are in scope.

- Keep path selection, ordering, diagnostics, exit status, the 32 MiB per-file limit and the single-file Git command. Never substitute working tree content on failure.
- Verify the staged CLI in isolated Git repositories. Trace reader invocations independently from checking exact output for partially staged, renamed, unusual and repeated paths. Exercise aggregate and individual size limits, errors and retry.
- Compare the standalone check and real commits with unchanged hooks at 441d6d376f. Record wall time, CPU, memory, I/O, process counts and variation. Keep check selection, concurrency, CI, rules and dependencies unchanged.

[Local acceptance and measurement evidence](artifacts/s1/report.md)
