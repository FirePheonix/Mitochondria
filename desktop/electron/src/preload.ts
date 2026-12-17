import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('weft', {
  invoke: (cmd: string, args?: object): Promise<unknown> => ipcRenderer.invoke('weft:invoke', cmd, args ?? {}),
});
