import type { JsonObject, JsonValue } from './http';

export const dataKinds = ['CSV', 'JSON', 'IMAGE'] as const;
export type DataKind = (typeof dataKinds)[number];

export interface OperationResponse {
  id: string;
  code: string;
  title: string;
  description: string;
  version: number;
  input_kind: DataKind;
  output_kind: DataKind;
  parameter_contract: JsonObject;
}

export interface WorkflowResponse {
  id: string;
  name: string;
  created_at: string;
  archived_at: string | null;
}

export interface VersionSummary {
  id: string;
  version: number;
  created_at: string;
}

export interface WorkflowVersionResponse extends VersionSummary {
  workflow_id: string;
  published_at: string;
}

export interface WorkflowListItem extends WorkflowResponse {
  latest_version: VersionSummary | null;
}

interface GraphNodeFields {
  operation_version_id: string;
  title: string;
  position_x: number;
  position_y: number;
}

export interface GraphRequest {
  nodes: (GraphNodeFields & { client_id: string; parameters: JsonValue })[];
  edges: { source_client_id: string; target_client_id: string }[];
}

export interface CreateWorkflowRequest {
  request_key: string;
  name: string;
  graph: GraphRequest;
}

export interface SaveVersionRequest {
  request_key: string;
  base_version_id: string;
  graph: GraphRequest;
}

export interface GraphResponse {
  nodes: (GraphNodeFields & { id: string; parameters: JsonObject })[];
  edges: { source_node_id: string; target_node_id: string }[];
}

export interface SavedVersionResponse extends WorkflowVersionResponse {
  graph: GraphResponse;
  operations: OperationResponse[];
}

export interface SaveWorkflowResponse {
  workflow: WorkflowResponse;
  version: WorkflowVersionResponse;
  graph: GraphResponse;
  node_id_map: { client_id: string; node_id: string }[];
}

export interface SaveLookupResponse {
  state: 'SUCCEEDED';
  result: SaveWorkflowResponse;
}
