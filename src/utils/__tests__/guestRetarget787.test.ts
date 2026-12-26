import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { retargetGuestTasks, sanitizeWorkspaceId } from '../guestQueueRetarget';
const read=(p:string)=>readFileSync(join(process.cwd(),p),'utf8').replace(/\\/g,'/');
describe('v7.8.8 guest retarget',()=>{
 it('retargets guest debt tx to real uid, resets retry',()=>{
  const {tasks,changed}=retargetGuestTasks([{targetUid:'guest',entityType:'transactions',entityId:'tx_debt_x',operation:'upsert',data:{id:'tx_debt_x',userId:'guest',amount:-200000},status:'failed',retryCount:10,lastError:'no PG'}],'real123');
  expect(changed).toBe(1); expect(tasks[0].targetUid).toBe('real123');
  expect(tasks[0].data.userId).toBe('real123'); expect(tasks[0].data.amount).toBe(-200000);
  expect(tasks[0].status).toBe('pending'); expect(tasks[0].retryCount).toBe(0);
 });
 it('leaves real/shared tasks and no-uid case untouched',()=>{
  const t=[{targetUid:'other',entityType:'transactions',entityId:'a',operation:'upsert',data:{userId:'other'}}];
  expect(retargetGuestTasks(t,'real123').changed).toBe(0);
  expect(retargetGuestTasks([{targetUid:'guest',entityType:'transactions',entityId:'a',operation:'upsert'}],null).changed).toBe(0);
  expect(sanitizeWorkspaceId('guest')).toBeNull(); expect(sanitizeWorkspaceId('ws1')).toBe('ws1');
 });
 it('wired into queue drain, token arrival, enqueue',()=>{
  const q=read('src/lib/syncQueue.ts');
  expect(q).toContain('retargetGuestQueue()');
  expect(q.split('this.retargetGuestQueue()').length).toBeGreaterThan(2);
  expect(read('src/context/AuthContext.tsx')).toContain("id === 'guest'");
 });
});
