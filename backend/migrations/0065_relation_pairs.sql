-- One fact per ordered pair of entries (0.8.2, phase 3): when the memory call says something new about the same pair
-- the fact is updated, not repeated. Nothing wrote relations before this release, so there is nothing to merge.
CREATE UNIQUE INDEX glossary_relations_pair ON glossary_relations (from_id, to_id);
