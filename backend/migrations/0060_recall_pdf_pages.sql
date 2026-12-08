-- Recall (0.8.1): a PDF's pages are passages of their own, so a result can open its PDF at the right page (Andy,
-- 2026-12-07: a PDF's extracted text reads badly, so open the source). `media_id` is the PDF's media file, `page` is
-- 1-based. Both are NULL for every other passage.
ALTER TABLE recall_passages
  ADD COLUMN media_id UUID,
  ADD COLUMN page     INTEGER;

-- Campaigns with a PDF are indexed again once (the records worker's next sweep, in the
-- background), so their PDFs get page
-- passages. Recall says "learning" for them meanwhile and keeps searching what it already has; other campaigns
-- are untouched.
DELETE FROM recall_index_state
 WHERE campaign_id IN (
   SELECT f.campaign_id FROM gm_note_files f JOIN media_files m ON m.id = f.media_id WHERE m.kind = 'pdf'
   UNION
   SELECT h.campaign_id FROM handout_files hf
     JOIN handouts h ON h.id = hf.handout_id JOIN media_files m ON m.id = hf.media_id WHERE m.kind = 'pdf'
 );
