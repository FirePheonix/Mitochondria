# Docker test network

Fake Linux devices for testing Mitochondria on one computer. Each container runs a real `mito-worker` and joins a coordinator on the host, so jobs, agents, terminals and memory go through the same path as a real second machine.

`claude` inside the containers is `fake-claude`, a stand-in that prints Claude Code's stream-json events, can hold real memory (`mem=<MB>` in the prompt, for `secs=<N>`), and adds a line to `NOTES.md` so the job has a patch to return. It needs no login and makes no network calls; no credentials go into a container.

```powershell
docker build -f scripts/docker-net/Dockerfile -t mito-net-worker .   # from the repo root
scripts/docker-net/up.ps1      # coordinator + this computer + two containers
scripts/docker-net/down.ps1    # stops only what up.ps1 started
```
