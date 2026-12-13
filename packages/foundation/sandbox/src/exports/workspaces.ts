export { WorkspaceController } from "../workspaces/controller";
export { FileWorkspaceStore } from "../workspaces/store";
export { WorkspaceFault, WorkspaceGuestFault } from "../workspaces/state";
export { workspaceKey } from "../workspaces/records";
export { MicrovmWorkspaceDriver } from "../workspaces/driver/microvm";
export type { WorkspaceMachineProfile } from "../workspaces/driver/microvm";
export type {
    WorkspaceNetwork,
    WorkspaceIdentity,
    WorkspaceSnapshot,
    WorkspaceExecution,
    WorkspaceRecord,
    WorkspaceView,
    WorkspaceStore,
    WorkspaceDriver,
    WorkspaceBridge,
    WorkspaceLimits,
    WorkspaceOptions,
} from "../interfaces/Workspace";
