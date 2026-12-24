// `isOpenOn` and `takesEvidenceOn` in shared/schema.ts, as SQL conditions for the queries that pick questions.
// The arguments are written into the statement, so pass aliases and a placeholder, never a value.
export const openSql = (question: string, day: string) => `(${question}.status = 'open' OR ${question}.closed_on > ${day})`
export const takesEvidenceSql = (question: string, root: string, day: string) =>
  `(${question}.archived_at IS NULL AND ${root}.archived_at IS NULL AND (${root}.id = ${question}.id OR ${openSql(root, day)}))`
