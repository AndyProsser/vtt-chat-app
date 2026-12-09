-- Memory evidence (0.8.2, phase 3): which passages an entry was learned from or is named in. An entry the AI learned is
-- visible to the table only while some table-visible passage backs it, so a secret named only in DM Notes stays out of
-- tales. `passage_id` has no foreign key on purpose: a re-index deletes and re-writes passages, and ids are derived
-- from content so an unchanged passage keeps its id; links to passages that are really gone are pruned at the next
-- refresh. Design: docs/tracker/plans/2026-12-09-0.8.2-phase-3-memory-learns.md.
CREATE TABLE glossary_evidence (
  entry_id     UUID NOT NULL REFERENCES glossary_terms (id) ON DELETE CASCADE,
  passage_id   UUID NOT NULL,
  campaign_id  UUID NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  PRIMARY KEY (entry_id, passage_id)
);
CREATE INDEX glossary_evidence_passage_idx ON glossary_evidence (passage_id);
CREATE INDEX glossary_evidence_campaign_idx ON glossary_evidence (campaign_id);
