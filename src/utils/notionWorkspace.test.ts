import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPageBreadcrumbs,
  computeRowFormulaUrgency,
  computeSubjectRollup,
  createBlock,
  createInitialWorkspace,
  createSubpage,
  deletePageAndDescendants,
  duplicatePage,
  exportPageToMarkdown,
  filterAndSortDbRows,
  insertBlockAfter,
  movePageParent,
  reorderBlock,
  searchWorkspacePages,
} from './notionWorkspace';

test('creates hierarchical subpages, builds breadcrumbs, and blocks cyclic moves', () => {
  const ws = createInitialWorkspace();
  const root = ws.pages[0];
  const { pages: p2, newPage: child } = createSubpage(ws.pages, root.id, 'Resumo Aula 2');
  const { pages: p3, newPage: grandChild } = createSubpage(p2, child.id, 'Exercícios');

  const crumbs = buildPageBreadcrumbs(p3, grandChild.id);
  assert.deepEqual(
    crumbs.map((c) => c.title),
    [root.title, 'Resumo Aula 2', 'Exercícios']
  );

  // Moving root under its own grandchild must be ignored (prevent cycle)
  const unchanged = movePageParent(p3, root.id, grandChild.id);
  assert.equal(unchanged.find((p) => p.id === root.id)?.parentId, null);

  // Valid move
  const moved = movePageParent(p3, grandChild.id, root.id);
  assert.equal(moved.find((p) => p.id === grandChild.id)?.parentId, root.id);
});

test('duplicates and deletes page subtrees safely without emptying workspace', () => {
  const ws = createInitialWorkspace();
  const rootId = ws.pages[0].id;
  const { pages: withDup, copy } = duplicatePage(ws.pages, rootId);
  assert.ok(copy);
  assert.equal(copy?.title.includes('(Cópia)'), true);

  const afterDelete = deletePageAndDescendants(withDup, rootId);
  assert.equal(afterDelete.some((p) => p.id === rootId), false);
  assert.equal(afterDelete.some((p) => p.parentId === rootId), false);
  assert.ok(afterDelete.length >= 1);
});

test('searches pages by title or block content and exports markdown', () => {
  const ws = createInitialWorkspace();
  const extra = createSubpage(ws.pages, ws.pages[0].id, 'Neuroanatomia');
  extra.newPage.blocks = [
    createBlock('heading1', { text: 'Sinapse Química' }),
    createBlock('todo', { text: 'Revisar acetilcolina', checked: true }),
    createBlock('divider'),
  ];

  const found = searchWorkspacePages(extra.pages, 'acetilcolina');
  assert.equal(found.length, 1);
  assert.equal(found[0].id, extra.newPage.id);

  const md = exportPageToMarkdown(extra.newPage);
  assert.ok(md.includes('# Sinapse Química'));
  assert.ok(md.includes('- [x] Revisar acetilcolina'));
  assert.ok(md.includes('---'));
});

test('inserts and reorders modular blocks accurately', () => {
  const b1 = createBlock('paragraph', { id: 'b1', text: 'Primeiro' });
  const b2 = createBlock('paragraph', { id: 'b2', text: 'Segundo' });
  const b3 = createBlock('callout', { id: 'b3', text: 'Inserido' });

  const inserted = insertBlockAfter([b1, b2], 'b1', b3);
  assert.deepEqual(inserted.map((b) => b.id), ['b1', 'b3', 'b2']);

  const reordered = reorderBlock(inserted, 'b2', 'b1');
  assert.deepEqual(reordered.map((b) => b.id), ['b2', 'b1', 'b3']);
});

test('computes formula urgency, subject rollups, and database filters/sorts', () => {
  const ws = createInitialWorkspace();
  const urgencyLate = computeRowFormulaUrgency(
    { ...ws.dbRows[0], dueDate: '2026-01-01', status: 'Em progresso' },
    '2026-01-05'
  );
  assert.equal(urgencyLate.tone, 'rose');
  assert.ok(urgencyLate.label.includes('Atrasado'));

  const rollup = computeSubjectRollup(ws.dbRows);
  assert.equal(rollup.length, 1);
  assert.equal(rollup[0].totalRows, 3);
  assert.equal(rollup[0].completedRows, 1);
  assert.equal(rollup[0].completionPercent, 33);

  const highOnly = filterAndSortDbRows(ws.dbRows, {
    search: '',
    statusFilter: 'all',
    priorityFilter: 'Alta',
    sortBy: 'priority',
  });
  assert.equal(highOnly.length, 1);
  assert.equal(highOnly[0].priority, 'Alta');
});
