import type { DocumentLanguage } from "../documents/types";

export type KnowledgeDestination =
  | { kind: "external"; url: string }
  | { kind: "document"; assetId: string; url?: string; language?: DocumentLanguage }
  | {
      kind: "document_pair";
      zhHkAssetId: string;
      enAssetId: string;
      zhHkUrl?: string;
      enUrl?: string;
    };

export type KnowledgePost = {
  id: string;
  title: string;
  topic: string;
  shortIntro: string;
  sourceName: string | null;
  destination: KnowledgeDestination;
  isPublished: boolean;
  sortOrder: number;
  /** The row's revision, sent back as `expectedRevision` on the next save (the optimistic fence). */
  revision?: number;
  createdAt: string;
  updatedAt: string;
};

export type KnowledgePostInput = {
  id?: string;
  expectedRevision?: number;
  title: string;
  topic: string;
  shortIntro: string;
  sourceName: string | null;
  destination: KnowledgeDestination;
  isPublished: boolean;
  sortOrder: number;
};

export type AdminKnowledgeStatus = "all" | "published" | "draft";

export type AdminKnowledgeQuery = {
  q?: string;
  page: number;
  pageSize: number;
  status: AdminKnowledgeStatus;
};

export type AdminKnowledgePage = {
  posts: KnowledgePost[];
  total: number;
  page: number;
  pageSize: number;
};

export type KnowledgeAuditLog = {
  actor_user_id: string;
  action: "knowledge_post.create" | "knowledge_post.update" | "knowledge_post.delete";
  entity: "knowledge_post";
  entity_id: string;
  detail: Record<string, unknown>;
  timestamp: string;
};

export interface KnowledgeRepository {
  usesAtomicAudit?: boolean;
  listPublished(): Promise<KnowledgePost[]>;
  listAdmin(input: AdminKnowledgeQuery): Promise<AdminKnowledgePage>;
  upsert(input: KnowledgePostInput, actorUserId?: string): Promise<KnowledgePost>;
  remove(id: string, actorUserId?: string): Promise<void>;
  insertAuditLog(input: KnowledgeAuditLog): Promise<void>;
}
