import { getDb } from './store.js';
import { seedSkillsIfEmpty, ensureBundledSkills } from './skills/repo.js';
import { seedKnowledgeIfEmpty, ensureBundledKnowledge } from './kb/repo.js';
import { seedDataSourcesIfEmpty, ensureBundledDataSources } from './datasources/repo.js';

/** 初始化 SQLite + 演示种子数据（仅 Admin API 进程调用） */
export async function bootstrapData() {
  getDb();
  seedSkillsIfEmpty();
  ensureBundledSkills();
  await seedKnowledgeIfEmpty();
  await ensureBundledKnowledge();
  seedDataSourcesIfEmpty();
  ensureBundledDataSources();
}

/** Runtime 进程：只连接已有库，不跑迁移/种子（避免双进程写锁） */
export function connectDb() {
  getDb();
}
