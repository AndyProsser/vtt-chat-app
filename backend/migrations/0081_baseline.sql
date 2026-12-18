-- The schema as of 0.9.2, in place of migrations 0001 to 0080 (they are in git before this file). Made with pg_dump.
-- Numbered after 0080 so that a campaign file exported by 0.9.2 does not look newer than this server.
-- Never edited once released: add a new file.

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;

CREATE FUNCTION forbid_private_passages() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM recording_tracks WHERE id = ANY (NEW.source_ids) AND private) THEN
    RAISE EXCEPTION 'a private track must never become a Recall passage'
      USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM chat_messages WHERE id = ANY (NEW.source_ids) AND recipient_id IS NOT NULL) THEN
    RAISE EXCEPTION 'a whisper must never become a Recall passage'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION forbid_private_transcripts() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF (SELECT private FROM recording_tracks WHERE id = NEW.track_id) THEN
    RAISE EXCEPTION 'track % is private and must never be transcribed', NEW.track_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TABLE avatar_files (
    id text NOT NULL,
    user_id uuid NOT NULL,
    created_at bigint NOT NULL
);

CREATE TABLE campaign_memory_applied (
    recording_id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    applied_at bigint NOT NULL
);

CREATE TABLE campaign_memory_premerge (
    id uuid CONSTRAINT campaign_memory_id_not_null NOT NULL,
    campaign_id uuid CONSTRAINT campaign_memory_campaign_id_not_null NOT NULL,
    kind text CONSTRAINT campaign_memory_kind_not_null NOT NULL,
    name text CONSTRAINT campaign_memory_name_not_null NOT NULL,
    aliases jsonb DEFAULT '[]'::jsonb CONSTRAINT campaign_memory_aliases_not_null NOT NULL,
    gist text CONSTRAINT campaign_memory_gist_not_null NOT NULL,
    first_recording_id uuid,
    first_seen bigint CONSTRAINT campaign_memory_first_seen_not_null NOT NULL,
    last_seen bigint CONSTRAINT campaign_memory_last_seen_not_null NOT NULL,
    times_seen integer DEFAULT 1 CONSTRAINT campaign_memory_times_seen_not_null NOT NULL,
    CONSTRAINT campaign_memory_gist_check CHECK (((char_length(gist) >= 1) AND (char_length(gist) <= 400))),
    CONSTRAINT campaign_memory_kind_check CHECK ((kind = ANY (ARRAY['npc'::text, 'creature'::text, 'location'::text, 'faction'::text, 'quest'::text, 'item'::text]))),
    CONSTRAINT campaign_memory_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 100)))
);

CREATE TABLE campaign_welcome (
    campaign_id uuid NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    handout_id uuid,
    updated_at bigint NOT NULL,
    CONSTRAINT campaign_welcome_note_check CHECK ((char_length(note) <= 4000))
);

CREATE TABLE campaigns (
    id uuid NOT NULL,
    name text NOT NULL,
    created_at bigint NOT NULL,
    allow_join boolean DEFAULT true NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    bard text DEFAULT 'tavern'::text NOT NULL,
    CONSTRAINT campaigns_bard_check CHECK ((bard = ANY (ARRAY['tavern'::text, 'dry'::text, 'drunken'::text, 'sarcastic'::text, 'bored'::text]))),
    CONSTRAINT campaigns_description_check CHECK ((char_length(description) <= 4000))
);

CREATE TABLE chapter_notes_cache (
    recording_id uuid NOT NULL,
    subject text NOT NULL,
    text text NOT NULL,
    created_at bigint NOT NULL
);

CREATE TABLE characters (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    name text NOT NULL,
    class_name text,
    race text,
    level integer,
    avatar_url text,
    source_url text,
    synced_at bigint,
    source_avatar text,
    sheet jsonb
);

CREATE TABLE chat_messages (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    sender_id uuid,
    sender_name text NOT NULL,
    recipient_id uuid,
    text text NOT NULL,
    at bigint NOT NULL,
    kind text DEFAULT 'chat'::text NOT NULL,
    lang text,
    speaker text,
    card jsonb,
    welcome boolean DEFAULT false NOT NULL,
    CONSTRAINT chat_messages_check CHECK (((recipient_id IS NULL) OR (sender_id IS NOT NULL))),
    CONSTRAINT chat_messages_text_check CHECK (((char_length(text) >= 1) AND (char_length(text) <= 4000)))
);

CREATE TABLE chat_reads (
    user_id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    read_at bigint NOT NULL
);

CREATE TABLE connection_log (
    id bigint NOT NULL,
    at bigint NOT NULL,
    campaign_id uuid NOT NULL,
    user_id uuid NOT NULL,
    kind text NOT NULL,
    rtt_ms real,
    jitter_ms real,
    loss_pct real,
    CONSTRAINT connection_log_kind_check CHECK ((kind = ANY (ARRAY['sample'::text, 'online'::text, 'offline'::text, 'voice-in'::text, 'voice-out'::text])))
);

CREATE SEQUENCE connection_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE connection_log_id_seq OWNED BY connection_log.id;

CREATE TABLE device_requests (
    id uuid NOT NULL,
    user_code_hash text NOT NULL,
    poll_secret_hash text NOT NULL,
    device_label text,
    request_ip text,
    created_at bigint NOT NULL,
    expires_at bigint NOT NULL,
    approved_user_id uuid,
    delivered_at bigint,
    user_agent text
);

CREATE TABLE glossary_evidence (
    entry_id uuid NOT NULL,
    passage_id uuid NOT NULL,
    campaign_id uuid NOT NULL
);

CREATE TABLE glossary_relations (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    from_id uuid NOT NULL,
    to_id uuid NOT NULL,
    fact text NOT NULL,
    first_recording_id uuid,
    last_recording_id uuid,
    CONSTRAINT glossary_relations_fact_check CHECK (((char_length(fact) >= 1) AND (char_length(fact) <= 400)))
);

CREATE TABLE glossary_suggestions (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    entry_id uuid NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    aliases jsonb DEFAULT '[]'::jsonb NOT NULL,
    gist text DEFAULT ''::text NOT NULL,
    recording_id uuid,
    status text DEFAULT 'open'::text NOT NULL,
    created_at bigint NOT NULL,
    CONSTRAINT glossary_suggestions_gist_check CHECK ((char_length(gist) <= 400)),
    CONSTRAINT glossary_suggestions_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 100))),
    CONSTRAINT glossary_suggestions_status_check CHECK ((status = ANY (ARRAY['open'::text, 'dismissed'::text, 'accepted'::text])))
);

CREATE TABLE glossary_terms (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    term text NOT NULL,
    kind text DEFAULT 'other'::text NOT NULL,
    aliases jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'approved'::text NOT NULL,
    created_at bigint NOT NULL,
    gist text DEFAULT ''::text NOT NULL,
    source text DEFAULT 'dm'::text NOT NULL,
    visibility text DEFAULT 'dm'::text NOT NULL,
    resolved boolean DEFAULT false NOT NULL,
    dm_owned boolean DEFAULT true NOT NULL,
    first_recording_id uuid,
    last_recording_id uuid,
    first_seen bigint,
    last_seen bigint,
    times_seen integer DEFAULT 0 NOT NULL,
    times_recalled integer DEFAULT 0 NOT NULL,
    pending_gist text,
    pending_gist_recording_id uuid,
    embedding public.vector(256),
    parent_id uuid,
    CONSTRAINT glossary_terms_gist_check CHECK ((char_length(gist) <= 400)),
    CONSTRAINT glossary_terms_kind_check CHECK ((kind = ANY (ARRAY['person'::text, 'creature'::text, 'place'::text, 'group'::text, 'item'::text, 'quest'::text, 'thread'::text, 'spell'::text, 'other'::text]))),
    CONSTRAINT glossary_terms_pending_gist_check CHECK ((char_length(pending_gist) <= 400)),
    CONSTRAINT glossary_terms_source_check CHECK ((source = ANY (ARRAY['dm'::text, 'session'::text, 'recall'::text, 'import-text'::text, 'import-audio'::text]))),
    CONSTRAINT glossary_terms_status_check CHECK ((status = ANY (ARRAY['approved'::text, 'suggested'::text]))),
    CONSTRAINT glossary_terms_term_check CHECK (((char_length(term) >= 1) AND (char_length(term) <= 100))),
    CONSTRAINT glossary_terms_visibility_check CHECK ((visibility = ANY (ARRAY['table'::text, 'dm'::text])))
);

CREATE TABLE gm_note_files (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    media_id uuid NOT NULL,
    name text NOT NULL,
    created_at bigint NOT NULL,
    CONSTRAINT gm_note_files_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200)))
);

CREATE TABLE gm_notes (
    campaign_id uuid NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    updated_at bigint NOT NULL,
    updated_by uuid
);

CREATE TABLE handout_files (
    handout_id uuid NOT NULL,
    "position" integer NOT NULL,
    media_id uuid NOT NULL,
    CONSTRAINT handout_files_position_check CHECK ((("position" >= 0) AND ("position" <= 11)))
);

CREATE TABLE handout_marks (
    handout_id uuid NOT NULL,
    user_id uuid NOT NULL,
    pinned boolean DEFAULT false NOT NULL,
    archived boolean DEFAULT false NOT NULL,
    read_at bigint
);

CREATE TABLE handout_recipients (
    handout_id uuid NOT NULL,
    user_id uuid NOT NULL
);

CREATE TABLE handouts (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    title text NOT NULL,
    kind text NOT NULL,
    body text,
    visibility text DEFAULT 'dm'::text NOT NULL,
    created_by uuid,
    created_at bigint NOT NULL,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    welcome boolean DEFAULT false NOT NULL,
    CONSTRAINT handouts_body_check CHECK (((body IS NULL) OR (char_length(body) <= 20000))),
    CONSTRAINT handouts_kind_check CHECK ((kind = ANY (ARRAY['image'::text, 'map'::text, 'pdf'::text, 'text'::text]))),
    CONSTRAINT handouts_text_needs_body CHECK (((kind <> 'text'::text) OR (body IS NOT NULL))),
    CONSTRAINT handouts_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200))),
    CONSTRAINT handouts_visibility_check CHECK ((visibility = ANY (ARRAY['dm'::text, 'all'::text, 'some'::text])))
);

CREATE TABLE instance_runtime (
    id smallint DEFAULT 1 NOT NULL,
    online_users integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    recall_active_until bigint DEFAULT 0 NOT NULL,
    voice_users integer DEFAULT 0 NOT NULL,
    CONSTRAINT instance_runtime_id_check CHECK ((id = 1))
);

CREATE TABLE instance_settings (
    id smallint DEFAULT 1 NOT NULL,
    campaign_creation text DEFAULT 'closed'::text NOT NULL,
    offline_limit_days integer DEFAULT 30 NOT NULL,
    invite_expiry_days integer DEFAULT 7 NOT NULL,
    consent_version text DEFAULT '1'::text NOT NULL,
    ai jsonb DEFAULT '{}'::jsonb NOT NULL,
    signup_requests text DEFAULT 'off'::text NOT NULL,
    campaign_directory text DEFAULT 'on'::text NOT NULL,
    audio_purge_on_next_session text DEFAULT 'off'::text NOT NULL,
    local_ai jsonb,
    max_recording_tables integer DEFAULT 2 NOT NULL,
    table_rules jsonb,
    usage_counters text DEFAULT 'off'::text NOT NULL,
    CONSTRAINT instance_settings_audio_purge_on_next_session_check CHECK ((audio_purge_on_next_session = ANY (ARRAY['on'::text, 'off'::text]))),
    CONSTRAINT instance_settings_campaign_creation_check CHECK ((campaign_creation = ANY (ARRAY['closed'::text, 'open'::text]))),
    CONSTRAINT instance_settings_campaign_directory_check CHECK ((campaign_directory = ANY (ARRAY['on'::text, 'off'::text]))),
    CONSTRAINT instance_settings_id_check CHECK ((id = 1)),
    CONSTRAINT instance_settings_invite_expiry_days_check CHECK ((invite_expiry_days > 0)),
    CONSTRAINT instance_settings_max_recording_tables_check CHECK ((max_recording_tables >= 0)),
    CONSTRAINT instance_settings_offline_limit_days_check CHECK ((offline_limit_days > 0)),
    CONSTRAINT instance_settings_signup_requests_check CHECK ((signup_requests = ANY (ARRAY['on'::text, 'off'::text]))),
    CONSTRAINT instance_settings_usage_counters_check CHECK ((usage_counters = ANY (ARRAY['on'::text, 'off'::text])))
);

CREATE TABLE invites (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    code_hash text NOT NULL,
    created_by uuid NOT NULL,
    created_at bigint NOT NULL,
    expires_at bigint NOT NULL,
    uses integer DEFAULT 0 NOT NULL,
    revoked_at bigint
);

CREATE TABLE jobs (
    id uuid NOT NULL,
    kind text NOT NULL,
    recording_id uuid,
    state text DEFAULT 'queued'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 5 NOT NULL,
    run_after bigint NOT NULL,
    locked_until bigint,
    last_error text,
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL,
    locked_by text,
    usage jsonb,
    order_released boolean DEFAULT false NOT NULL,
    models jsonb,
    campaign_id uuid,
    progress text,
    progress_at bigint,
    CONSTRAINT jobs_state_check CHECK ((state = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'failed'::text, 'cancelled'::text])))
);

CREATE TABLE jobs_paused (
    only_row boolean DEFAULT true NOT NULL,
    since bigint NOT NULL,
    CONSTRAINT jobs_paused_only_row_check CHECK (only_row)
);

CREATE TABLE join_requests (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    user_id uuid NOT NULL,
    message text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at bigint NOT NULL,
    decided_at bigint,
    decided_by uuid,
    CONSTRAINT join_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'declined'::text, 'withdrawn'::text])))
);

CREATE TABLE loot_items (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    name text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    quantity integer DEFAULT 1 NOT NULL,
    dropped_by uuid,
    dropped_at bigint,
    claimed_by uuid,
    claimed_at bigint,
    kind text DEFAULT 'item'::text NOT NULL,
    claimed_for text,
    split jsonb,
    item_type text DEFAULT 'other'::text NOT NULL,
    rarity text,
    srd_id text,
    confirmed boolean DEFAULT false NOT NULL,
    CONSTRAINT loot_items_check CHECK ((((claimed_at IS NULL) = (claimed_by IS NULL)) OR (claimed_by IS NULL))),
    CONSTRAINT loot_items_claimed_for_check CHECK ((claimed_for = ANY (ARRAY['self'::text, 'party'::text, 'split'::text, 'assigned'::text]))),
    CONSTRAINT loot_items_description_check CHECK ((char_length(description) <= 2000)),
    CONSTRAINT loot_items_kind_check CHECK ((kind = ANY (ARRAY['item'::text, 'coin'::text]))),
    CONSTRAINT loot_items_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 200))),
    CONSTRAINT loot_items_quantity_check CHECK (((quantity >= 1) AND (quantity <= 100000))),
    CONSTRAINT loot_items_rarity_check CHECK ((rarity = ANY (ARRAY['common'::text, 'uncommon'::text, 'rare'::text, 'very rare'::text, 'legendary'::text, 'artifact'::text])))
);

CREATE TABLE lore_builds (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    status text NOT NULL,
    done integer DEFAULT 0 NOT NULL,
    total integer DEFAULT 0 NOT NULL,
    seq bigint NOT NULL,
    notified boolean DEFAULT false NOT NULL,
    created_at bigint DEFAULT 0 NOT NULL,
    source_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    CONSTRAINT lore_builds_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'failed'::text, 'done'::text])))
);

CREATE SEQUENCE lore_builds_seq_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE lore_builds_seq_seq OWNED BY lore_builds.seq;

CREATE TABLE lore_chunks (
    source_id uuid NOT NULL,
    content_hash text NOT NULL,
    chunk_index integer NOT NULL,
    result jsonb NOT NULL
);

CREATE TABLE lore_items (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    body jsonb NOT NULL,
    source_ids jsonb NOT NULL,
    fingerprint text NOT NULL,
    state text DEFAULT 'waiting'::text NOT NULL,
    created_at bigint NOT NULL,
    build_id uuid,
    CONSTRAINT lore_items_state_check CHECK ((state = ANY (ARRAY['waiting'::text, 'accepted'::text, 'skipped'::text])))
);

CREATE TABLE lore_sources (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    title text NOT NULL,
    kind text NOT NULL,
    status text NOT NULL,
    text text,
    media_id uuid,
    content_hash text NOT NULL,
    built_hash text,
    created_at bigint NOT NULL,
    updated_at bigint NOT NULL,
    archived_at bigint,
    CONSTRAINT lore_sources_kind_check CHECK ((kind = ANY (ARRAY['text'::text, 'markdown'::text, 'paste'::text, 'docx'::text, 'pdf'::text, 'image'::text, 'audio'::text]))),
    CONSTRAINT lore_sources_status_check CHECK ((status = ANY (ARRAY['reading'::text, 'ready'::text, 'no-text'::text, 'failed'::text]))),
    CONSTRAINT lore_sources_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))
);

CREATE TABLE magic_links (
    id uuid NOT NULL,
    email text NOT NULL,
    purpose text NOT NULL,
    token_hash text NOT NULL,
    created_at bigint NOT NULL,
    expires_at bigint NOT NULL,
    used_at bigint,
    CONSTRAINT magic_links_purpose_check CHECK ((purpose = ANY (ARRAY['signin'::text, 'reset'::text, 'link'::text])))
);

CREATE TABLE media_files (
    id uuid NOT NULL,
    owner_id uuid,
    kind text NOT NULL,
    mime text NOT NULL,
    bytes bigint NOT NULL,
    sha256 text NOT NULL,
    original_name text NOT NULL,
    created_at bigint NOT NULL,
    CONSTRAINT media_files_bytes_check CHECK ((bytes > 0)),
    CONSTRAINT media_files_kind_check CHECK ((kind = ANY (ARRAY['image'::text, 'pdf'::text, 'audio'::text, 'document'::text])))
);

CREATE TABLE memberships (
    campaign_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text NOT NULL,
    active_character_id uuid,
    suspended_character_id uuid,
    joined_at bigint NOT NULL,
    CONSTRAINT memberships_check CHECK (((role = 'player'::text) OR (active_character_id IS NULL))),
    CONSTRAINT memberships_check1 CHECK (((role = 'dm'::text) OR (suspended_character_id IS NULL))),
    CONSTRAINT memberships_role_check CHECK ((role = ANY (ARRAY['dm'::text, 'player'::text])))
);

CREATE TABLE notes_chunk_cache (
    recording_id uuid NOT NULL,
    unit text NOT NULL,
    chunk_index integer NOT NULL,
    chunk_hash text NOT NULL,
    text text NOT NULL,
    created_at bigint NOT NULL
);

CREATE TABLE notifications (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    campaign_id uuid,
    kind text NOT NULL,
    title text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at bigint NOT NULL,
    read_at bigint,
    pushed_at bigint
);

CREATE TABLE recall_index_state (
    campaign_id uuid NOT NULL,
    model text NOT NULL,
    dimensions integer NOT NULL,
    indexed_at bigint NOT NULL,
    layout integer DEFAULT 1 NOT NULL
);

CREATE TABLE recall_lexemes (
    campaign_id uuid NOT NULL,
    word text NOT NULL,
    ndoc integer NOT NULL,
    total integer NOT NULL
);

CREATE TABLE recall_marks (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    dm_user_id uuid NOT NULL,
    passage_id uuid,
    entry_id uuid,
    day date NOT NULL,
    opened_at bigint NOT NULL,
    recording_id uuid,
    promoted_at bigint,
    CONSTRAINT recall_marks_check CHECK ((num_nonnulls(passage_id, entry_id) = 1))
);

CREATE TABLE recall_passages (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    source text NOT NULL,
    recording_id uuid,
    at_ms bigint,
    ref text,
    label text NOT NULL,
    visibility text NOT NULL,
    source_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    text text NOT NULL,
    tsv tsvector GENERATED ALWAYS AS (to_tsvector('english'::regconfig, text)) STORED,
    embedding public.vector(256),
    model text,
    created_at bigint NOT NULL,
    media_id uuid,
    page integer,
    audience text DEFAULT 'dm'::text NOT NULL,
    CONSTRAINT recall_passages_audience_check CHECK ((audience = ANY (ARRAY['dm'::text, 'members'::text]))),
    CONSTRAINT recall_passages_members_may_read CHECK (((audience = 'dm'::text) OR (source = ANY (ARRAY['tale'::text, 'handout'::text])))),
    CONSTRAINT recall_passages_source_check CHECK ((source = ANY (ARRAY['transcript'::text, 'notes'::text, 'dm-summary'::text, 'dm-notes'::text, 'handout'::text, 'lore'::text, 'chat'::text, 'tale'::text]))),
    CONSTRAINT recall_passages_visibility_check CHECK ((visibility = ANY (ARRAY['table'::text, 'dm'::text])))
);

CREATE TABLE recording_consents (
    recording_id uuid NOT NULL,
    user_id text NOT NULL,
    heard_at bigint NOT NULL
);

CREATE TABLE recording_events (
    id bigint NOT NULL,
    recording_id uuid NOT NULL,
    at bigint NOT NULL,
    event text NOT NULL,
    detail jsonb,
    CONSTRAINT recording_events_event_check CHECK ((event = ANY (ARRAY['started'::text, 'paused'::text, 'resumed'::text, 'stopped'::text, 'interrupted'::text, 'sound'::text, 'scene'::text, 'chat'::text, 'voice'::text, 'group'::text, 'aside'::text, 'loot'::text, 'timer'::text])))
);

CREATE SEQUENCE recording_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE recording_events_id_seq OWNED BY recording_events.id;

CREATE TABLE recording_tracks (
    id uuid NOT NULL,
    recording_id uuid NOT NULL,
    speaker_id text NOT NULL,
    speaker_name text NOT NULL,
    file_path text NOT NULL,
    start_offset_ms bigint DEFAULT 0 NOT NULL,
    private boolean DEFAULT false NOT NULL,
    transcribed_at bigint,
    purged_at bigint
);

CREATE TABLE recordings (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    started_at bigint NOT NULL,
    stopped_at bigint,
    status text DEFAULT 'recording'::text NOT NULL,
    audio_notice_at bigint,
    CONSTRAINT recordings_status_check CHECK ((status = ANY (ARRAY['recording'::text, 'stopped'::text, 'processing'::text, 'processed'::text, 'failed'::text])))
);

CREATE TABLE scenes (
    id uuid NOT NULL,
    owner_id uuid,
    name text NOT NULL,
    layers jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at bigint NOT NULL,
    CONSTRAINT scenes_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 120)))
);

CREATE TABLE scheduled_sessions (
    id uuid NOT NULL,
    campaign_id uuid NOT NULL,
    starts_at bigint NOT NULL,
    title text NOT NULL,
    notes text DEFAULT ''::text NOT NULL,
    created_by uuid,
    created_at bigint NOT NULL,
    cancelled_at bigint,
    duration_minutes integer DEFAULT 180 NOT NULL,
    CONSTRAINT scheduled_sessions_duration_minutes_check CHECK (((duration_minutes >= 15) AND (duration_minutes <= 720))),
    CONSTRAINT scheduled_sessions_notes_check CHECK ((char_length(notes) <= 2000)),
    CONSTRAINT scheduled_sessions_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 200)))
);

CREATE TABLE session_reads (
    user_id uuid NOT NULL,
    recording_id uuid NOT NULL,
    read_at bigint NOT NULL
);

CREATE TABLE session_reminders (
    session_id uuid NOT NULL,
    offset_min integer NOT NULL,
    sent_at bigint NOT NULL
);

CREATE TABLE session_rsvps (
    session_id uuid NOT NULL,
    user_id uuid NOT NULL,
    status text NOT NULL,
    updated_at bigint NOT NULL,
    CONSTRAINT session_rsvps_status_check CHECK ((status = ANY (ARRAY['yes'::text, 'late'::text, 'no'::text])))
);

CREATE TABLE sessions (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    device_label text,
    created_at bigint NOT NULL,
    last_seen_at bigint NOT NULL,
    revoked_at bigint,
    device_os text,
    device_browser text,
    device_kind text
);

CREATE TABLE signup_requests (
    id uuid NOT NULL,
    email text NOT NULL,
    display_name text NOT NULL,
    message text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at bigint NOT NULL,
    decided_at bigint,
    CONSTRAINT signup_requests_email_check CHECK ((email = lower(email))),
    CONSTRAINT signup_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);

CREATE TABLE sound_prefs (
    user_id uuid NOT NULL,
    favourites jsonb DEFAULT '[]'::jsonb NOT NULL,
    hot_slots jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at bigint NOT NULL
);

CREATE TABLE sound_takes (
    id uuid NOT NULL,
    sound_id uuid NOT NULL,
    media_id uuid NOT NULL,
    level real DEFAULT 1 NOT NULL,
    "position" integer NOT NULL,
    CONSTRAINT sound_takes_level_check CHECK (((level >= (0)::double precision) AND (level <= (1)::double precision)))
);

CREATE TABLE soundboards (
    id uuid NOT NULL,
    owner_id uuid,
    name text NOT NULL,
    buttons jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at bigint NOT NULL,
    CONSTRAINT soundboards_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 120)))
);

CREATE TABLE sounds (
    id uuid NOT NULL,
    owner_id uuid,
    name text NOT NULL,
    category text NOT NULL,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    created_at bigint NOT NULL,
    CONSTRAINT sounds_category_check CHECK ((category = ANY (ARRAY['effect'::text, 'ambience'::text, 'music'::text]))),
    CONSTRAINT sounds_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 120)))
);

CREATE TABLE summaries (
    id uuid NOT NULL,
    recording_id uuid NOT NULL,
    kind text NOT NULL,
    subject text DEFAULT ''::text NOT NULL,
    visibility text NOT NULL,
    text text NOT NULL,
    model_calls integer DEFAULT 0 NOT NULL,
    created_at bigint NOT NULL,
    CONSTRAINT summaries_check CHECK (((kind <> 'dm-only'::text) OR (visibility = 'dm'::text))),
    CONSTRAINT summaries_kind_check CHECK ((kind = ANY (ARRAY['session'::text, 'dm-only'::text, 'character'::text, 'chapter'::text, 'notes'::text]))),
    CONSTRAINT summaries_notes_dm_only CHECK (((kind <> 'notes'::text) OR (visibility = 'dm'::text))),
    CONSTRAINT summaries_visibility_check CHECK ((visibility = ANY (ARRAY['members'::text, 'dm'::text])))
);

CREATE TABLE transcript_segments (
    track_id uuid NOT NULL,
    seq integer NOT NULL,
    start_ms bigint NOT NULL,
    end_ms bigint NOT NULL,
    text text NOT NULL
);

CREATE TABLE usage_daily (
    day date NOT NULL,
    campaign_id uuid,
    feature text NOT NULL,
    uses integer DEFAULT 0 NOT NULL,
    people integer DEFAULT 0 NOT NULL,
    CONSTRAINT usage_daily_feature_check CHECK (((char_length(feature) >= 1) AND (char_length(feature) <= 64)))
);

CREATE TABLE usage_salt (
    day date NOT NULL,
    salt text NOT NULL
);

CREATE TABLE usage_seen (
    day date NOT NULL,
    campaign_id uuid,
    feature text NOT NULL,
    person text NOT NULL
);

CREATE TABLE users (
    id uuid NOT NULL,
    email text NOT NULL,
    display_name text NOT NULL,
    password_hash text,
    is_admin boolean DEFAULT false NOT NULL,
    consent_version text NOT NULL,
    consent_at bigint NOT NULL,
    created_at bigint NOT NULL,
    avatar_url text,
    email_digest boolean DEFAULT false NOT NULL,
    last_digest_at bigint,
    CONSTRAINT users_email_check CHECK ((email = lower(email)))
);

CREATE TABLE welcome_sends (
    campaign_id uuid NOT NULL,
    user_id uuid NOT NULL,
    note_at bigint,
    handout_id uuid,
    updated_at bigint NOT NULL
);

ALTER TABLE ONLY connection_log ALTER COLUMN id SET DEFAULT nextval('connection_log_id_seq'::regclass);

ALTER TABLE ONLY lore_builds ALTER COLUMN seq SET DEFAULT nextval('lore_builds_seq_seq'::regclass);

ALTER TABLE ONLY recording_events ALTER COLUMN id SET DEFAULT nextval('recording_events_id_seq'::regclass);

ALTER TABLE ONLY avatar_files
    ADD CONSTRAINT avatar_files_pkey PRIMARY KEY (id);

ALTER TABLE ONLY campaign_memory_applied
    ADD CONSTRAINT campaign_memory_applied_pkey PRIMARY KEY (recording_id);

ALTER TABLE ONLY campaign_memory_premerge
    ADD CONSTRAINT campaign_memory_pkey PRIMARY KEY (id);

ALTER TABLE ONLY campaign_welcome
    ADD CONSTRAINT campaign_welcome_pkey PRIMARY KEY (campaign_id);

ALTER TABLE ONLY campaigns
    ADD CONSTRAINT campaigns_pkey PRIMARY KEY (id);

ALTER TABLE ONLY chapter_notes_cache
    ADD CONSTRAINT chapter_notes_cache_pkey PRIMARY KEY (recording_id, subject);

ALTER TABLE ONLY characters
    ADD CONSTRAINT characters_pkey PRIMARY KEY (id);

ALTER TABLE ONLY chat_messages
    ADD CONSTRAINT chat_messages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY chat_reads
    ADD CONSTRAINT chat_reads_pkey PRIMARY KEY (user_id, campaign_id);

ALTER TABLE ONLY connection_log
    ADD CONSTRAINT connection_log_pkey PRIMARY KEY (id);

ALTER TABLE ONLY device_requests
    ADD CONSTRAINT device_requests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY device_requests
    ADD CONSTRAINT device_requests_user_code_hash_key UNIQUE (user_code_hash);

ALTER TABLE ONLY glossary_evidence
    ADD CONSTRAINT glossary_evidence_pkey PRIMARY KEY (entry_id, passage_id);

ALTER TABLE ONLY glossary_relations
    ADD CONSTRAINT glossary_relations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY glossary_suggestions
    ADD CONSTRAINT glossary_suggestions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY glossary_terms
    ADD CONSTRAINT glossary_terms_pkey PRIMARY KEY (id);

ALTER TABLE ONLY gm_note_files
    ADD CONSTRAINT gm_note_files_pkey PRIMARY KEY (id);

ALTER TABLE ONLY gm_notes
    ADD CONSTRAINT gm_notes_pkey PRIMARY KEY (campaign_id);

ALTER TABLE ONLY handout_files
    ADD CONSTRAINT handout_files_pkey PRIMARY KEY (handout_id, "position");

ALTER TABLE ONLY handout_marks
    ADD CONSTRAINT handout_marks_pkey PRIMARY KEY (handout_id, user_id);

ALTER TABLE ONLY handout_recipients
    ADD CONSTRAINT handout_recipients_pkey PRIMARY KEY (handout_id, user_id);

ALTER TABLE ONLY handouts
    ADD CONSTRAINT handouts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY instance_runtime
    ADD CONSTRAINT instance_runtime_pkey PRIMARY KEY (id);

ALTER TABLE ONLY instance_settings
    ADD CONSTRAINT instance_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY invites
    ADD CONSTRAINT invites_code_hash_key UNIQUE (code_hash);

ALTER TABLE ONLY invites
    ADD CONSTRAINT invites_pkey PRIMARY KEY (id);

ALTER TABLE ONLY jobs_paused
    ADD CONSTRAINT jobs_paused_pkey PRIMARY KEY (only_row);

ALTER TABLE ONLY jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY join_requests
    ADD CONSTRAINT join_requests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY loot_items
    ADD CONSTRAINT loot_items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY lore_builds
    ADD CONSTRAINT lore_builds_pkey PRIMARY KEY (id);

ALTER TABLE ONLY lore_chunks
    ADD CONSTRAINT lore_chunks_pkey PRIMARY KEY (source_id, content_hash, chunk_index);

ALTER TABLE ONLY lore_items
    ADD CONSTRAINT lore_items_campaign_id_fingerprint_key UNIQUE (campaign_id, fingerprint);

ALTER TABLE ONLY lore_items
    ADD CONSTRAINT lore_items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY lore_sources
    ADD CONSTRAINT lore_sources_pkey PRIMARY KEY (id);

ALTER TABLE ONLY magic_links
    ADD CONSTRAINT magic_links_pkey PRIMARY KEY (id);

ALTER TABLE ONLY magic_links
    ADD CONSTRAINT magic_links_token_hash_key UNIQUE (token_hash);

ALTER TABLE ONLY media_files
    ADD CONSTRAINT media_files_pkey PRIMARY KEY (id);

ALTER TABLE ONLY memberships
    ADD CONSTRAINT memberships_pkey PRIMARY KEY (campaign_id, user_id);

ALTER TABLE ONLY notes_chunk_cache
    ADD CONSTRAINT notes_chunk_cache_pkey PRIMARY KEY (recording_id, unit, chunk_index);

ALTER TABLE ONLY notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY recall_index_state
    ADD CONSTRAINT recall_index_state_pkey PRIMARY KEY (campaign_id);

ALTER TABLE ONLY recall_lexemes
    ADD CONSTRAINT recall_lexemes_pkey PRIMARY KEY (campaign_id, word);

ALTER TABLE ONLY recall_marks
    ADD CONSTRAINT recall_marks_pkey PRIMARY KEY (id);

ALTER TABLE ONLY recall_passages
    ADD CONSTRAINT recall_passages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY recording_consents
    ADD CONSTRAINT recording_consents_pkey PRIMARY KEY (recording_id, user_id);

ALTER TABLE ONLY recording_events
    ADD CONSTRAINT recording_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY recording_tracks
    ADD CONSTRAINT recording_tracks_pkey PRIMARY KEY (id);

ALTER TABLE ONLY recordings
    ADD CONSTRAINT recordings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY scenes
    ADD CONSTRAINT scenes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY scheduled_sessions
    ADD CONSTRAINT scheduled_sessions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY session_reads
    ADD CONSTRAINT session_reads_pkey PRIMARY KEY (user_id, recording_id);

ALTER TABLE ONLY session_reminders
    ADD CONSTRAINT session_reminders_pkey PRIMARY KEY (session_id, offset_min);

ALTER TABLE ONLY session_rsvps
    ADD CONSTRAINT session_rsvps_pkey PRIMARY KEY (session_id, user_id);

ALTER TABLE ONLY sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY signup_requests
    ADD CONSTRAINT signup_requests_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sound_prefs
    ADD CONSTRAINT sound_prefs_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY sound_takes
    ADD CONSTRAINT sound_takes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY soundboards
    ADD CONSTRAINT soundboards_pkey PRIMARY KEY (id);

ALTER TABLE ONLY sounds
    ADD CONSTRAINT sounds_pkey PRIMARY KEY (id);

ALTER TABLE ONLY summaries
    ADD CONSTRAINT summaries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY summaries
    ADD CONSTRAINT summaries_recording_id_kind_subject_key UNIQUE (recording_id, kind, subject);

ALTER TABLE ONLY transcript_segments
    ADD CONSTRAINT transcript_segments_pkey PRIMARY KEY (track_id, seq);

ALTER TABLE ONLY usage_salt
    ADD CONSTRAINT usage_salt_pkey PRIMARY KEY (day);

ALTER TABLE ONLY users
    ADD CONSTRAINT users_email_key UNIQUE (email);

ALTER TABLE ONLY users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY welcome_sends
    ADD CONSTRAINT welcome_sends_pkey PRIMARY KEY (campaign_id, user_id);

CREATE UNIQUE INDEX campaign_memory_name_unique ON campaign_memory_premerge USING btree (campaign_id, lower(name));

CREATE INDEX characters_campaign_user_idx ON characters USING btree (campaign_id, user_id);

CREATE INDEX chat_messages_campaign_idx ON chat_messages USING btree (campaign_id, at, id);

CREATE INDEX chat_messages_recipient_idx ON chat_messages USING btree (recipient_id, at) WHERE (recipient_id IS NOT NULL);

CREATE INDEX connection_log_at ON connection_log USING btree (at);

CREATE INDEX connection_log_user ON connection_log USING btree (user_id, at);

CREATE INDEX glossary_evidence_campaign_idx ON glossary_evidence USING btree (campaign_id);

CREATE INDEX glossary_evidence_passage_idx ON glossary_evidence USING btree (passage_id);

CREATE INDEX glossary_relations_from_idx ON glossary_relations USING btree (from_id);

CREATE UNIQUE INDEX glossary_relations_pair ON glossary_relations USING btree (from_id, to_id);

CREATE INDEX glossary_relations_to_idx ON glossary_relations USING btree (to_id);

CREATE INDEX glossary_suggestions_campaign_idx ON glossary_suggestions USING btree (campaign_id, status);

CREATE UNIQUE INDEX glossary_suggestions_once ON glossary_suggestions USING btree (entry_id, lower(name));

CREATE UNIQUE INDEX glossary_terms_unique ON glossary_terms USING btree (campaign_id, lower(term));

CREATE INDEX gm_note_files_campaign_idx ON gm_note_files USING btree (campaign_id, created_at);

CREATE INDEX handouts_campaign_idx ON handouts USING btree (campaign_id, created_at);

CREATE UNIQUE INDEX handouts_one_welcome ON handouts USING btree (campaign_id) WHERE welcome;

CREATE INDEX jobs_campaign_idx ON jobs USING btree (campaign_id);

CREATE INDEX jobs_claim_idx ON jobs USING btree (state, run_after);

CREATE INDEX jobs_recording_idx ON jobs USING btree (recording_id);

CREATE INDEX join_requests_campaign ON join_requests USING btree (campaign_id, created_at);

CREATE UNIQUE INDEX join_requests_one_pending ON join_requests USING btree (campaign_id, user_id) WHERE (status = 'pending'::text);

CREATE INDEX join_requests_user ON join_requests USING btree (user_id, created_at);

CREATE INDEX loot_items_campaign_idx ON loot_items USING btree (campaign_id, dropped_at);

CREATE INDEX lore_builds_campaign_idx ON lore_builds USING btree (campaign_id, seq DESC);

CREATE INDEX lore_items_build_idx ON lore_items USING btree (build_id);

CREATE INDEX lore_items_waiting_idx ON lore_items USING btree (campaign_id, state, created_at);

CREATE INDEX lore_sources_campaign_idx ON lore_sources USING btree (campaign_id, created_at);

CREATE INDEX memberships_user_idx ON memberships USING btree (user_id);

CREATE INDEX notifications_unpushed_idx ON notifications USING btree (created_at) WHERE (pushed_at IS NULL);

CREATE INDEX notifications_user_idx ON notifications USING btree (user_id, created_at);

CREATE UNIQUE INDEX one_dm_per_campaign ON memberships USING btree (campaign_id) WHERE (role = 'dm'::text);

CREATE UNIQUE INDEX recall_marks_once_a_day ON recall_marks USING btree (dm_user_id, COALESCE(passage_id, entry_id), day);

CREATE INDEX recall_passages_embedding_idx ON recall_passages USING hnsw (embedding public.vector_cosine_ops);

CREATE INDEX recall_passages_recording_idx ON recall_passages USING btree (recording_id);

CREATE INDEX recall_passages_scope_idx ON recall_passages USING btree (campaign_id, source, ref);

CREATE INDEX recall_passages_tsv_idx ON recall_passages USING gin (tsv);

CREATE INDEX recording_events_recording_idx ON recording_events USING btree (recording_id, at, id);

CREATE INDEX recording_tracks_recording_idx ON recording_tracks USING btree (recording_id);

CREATE INDEX recordings_campaign_idx ON recordings USING btree (campaign_id, started_at);

CREATE INDEX scheduled_sessions_campaign_idx ON scheduled_sessions USING btree (campaign_id, starts_at);

CREATE INDEX sessions_user_idx ON sessions USING btree (user_id);

CREATE INDEX signup_requests_status ON signup_requests USING btree (status, created_at);

CREATE INDEX sound_takes_sound_idx ON sound_takes USING btree (sound_id, "position");

CREATE INDEX sounds_owner_idx ON sounds USING btree (owner_id, created_at);

CREATE INDEX summaries_fts_idx ON summaries USING gin (to_tsvector('english'::regconfig, text));

CREATE INDEX transcript_segments_fts_idx ON transcript_segments USING gin (to_tsvector('english'::regconfig, text));

CREATE UNIQUE INDEX usage_daily_key ON usage_daily USING btree (day, COALESCE(campaign_id, '00000000-0000-0000-0000-000000000000'::uuid), feature);

CREATE UNIQUE INDEX usage_seen_key ON usage_seen USING btree (day, COALESCE(campaign_id, '00000000-0000-0000-0000-000000000000'::uuid), feature, person);

CREATE TRIGGER recall_passages_not_private BEFORE INSERT OR UPDATE ON recall_passages FOR EACH ROW EXECUTE FUNCTION forbid_private_passages();

CREATE TRIGGER transcript_segments_not_private BEFORE INSERT ON transcript_segments FOR EACH ROW EXECUTE FUNCTION forbid_private_transcripts();

ALTER TABLE ONLY avatar_files
    ADD CONSTRAINT avatar_files_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY campaign_memory_applied
    ADD CONSTRAINT campaign_memory_applied_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY campaign_memory_premerge
    ADD CONSTRAINT campaign_memory_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY campaign_welcome
    ADD CONSTRAINT campaign_welcome_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY campaign_welcome
    ADD CONSTRAINT campaign_welcome_handout_id_fkey FOREIGN KEY (handout_id) REFERENCES handouts(id) ON DELETE SET NULL;

ALTER TABLE ONLY chapter_notes_cache
    ADD CONSTRAINT chapter_notes_cache_recording_id_fkey FOREIGN KEY (recording_id) REFERENCES recordings(id) ON DELETE CASCADE;

ALTER TABLE ONLY characters
    ADD CONSTRAINT characters_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY characters
    ADD CONSTRAINT characters_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY chat_messages
    ADD CONSTRAINT chat_messages_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY chat_messages
    ADD CONSTRAINT chat_messages_recipient_id_fkey FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY chat_messages
    ADD CONSTRAINT chat_messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY chat_reads
    ADD CONSTRAINT chat_reads_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY chat_reads
    ADD CONSTRAINT chat_reads_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY connection_log
    ADD CONSTRAINT connection_log_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY connection_log
    ADD CONSTRAINT connection_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY device_requests
    ADD CONSTRAINT device_requests_approved_user_id_fkey FOREIGN KEY (approved_user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY glossary_evidence
    ADD CONSTRAINT glossary_evidence_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY glossary_evidence
    ADD CONSTRAINT glossary_evidence_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES glossary_terms(id) ON DELETE CASCADE;

ALTER TABLE ONLY glossary_relations
    ADD CONSTRAINT glossary_relations_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY glossary_relations
    ADD CONSTRAINT glossary_relations_from_id_fkey FOREIGN KEY (from_id) REFERENCES glossary_terms(id) ON DELETE CASCADE;

ALTER TABLE ONLY glossary_relations
    ADD CONSTRAINT glossary_relations_to_id_fkey FOREIGN KEY (to_id) REFERENCES glossary_terms(id) ON DELETE CASCADE;

ALTER TABLE ONLY glossary_suggestions
    ADD CONSTRAINT glossary_suggestions_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY glossary_suggestions
    ADD CONSTRAINT glossary_suggestions_entry_id_fkey FOREIGN KEY (entry_id) REFERENCES glossary_terms(id) ON DELETE CASCADE;

ALTER TABLE ONLY glossary_terms
    ADD CONSTRAINT glossary_terms_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY glossary_terms
    ADD CONSTRAINT glossary_terms_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES glossary_terms(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE ONLY gm_note_files
    ADD CONSTRAINT gm_note_files_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY gm_note_files
    ADD CONSTRAINT gm_note_files_media_id_fkey FOREIGN KEY (media_id) REFERENCES media_files(id);

ALTER TABLE ONLY gm_notes
    ADD CONSTRAINT gm_notes_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY gm_notes
    ADD CONSTRAINT gm_notes_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY handout_files
    ADD CONSTRAINT handout_files_handout_id_fkey FOREIGN KEY (handout_id) REFERENCES handouts(id) ON DELETE CASCADE;

ALTER TABLE ONLY handout_files
    ADD CONSTRAINT handout_files_media_id_fkey FOREIGN KEY (media_id) REFERENCES media_files(id);

ALTER TABLE ONLY handout_marks
    ADD CONSTRAINT handout_marks_handout_id_fkey FOREIGN KEY (handout_id) REFERENCES handouts(id) ON DELETE CASCADE;

ALTER TABLE ONLY handout_marks
    ADD CONSTRAINT handout_marks_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY handout_recipients
    ADD CONSTRAINT handout_recipients_handout_id_fkey FOREIGN KEY (handout_id) REFERENCES handouts(id) ON DELETE CASCADE;

ALTER TABLE ONLY handout_recipients
    ADD CONSTRAINT handout_recipients_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY handouts
    ADD CONSTRAINT handouts_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY handouts
    ADD CONSTRAINT handouts_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY invites
    ADD CONSTRAINT invites_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY invites
    ADD CONSTRAINT invites_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id);

ALTER TABLE ONLY jobs
    ADD CONSTRAINT jobs_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY jobs
    ADD CONSTRAINT jobs_recording_id_fkey FOREIGN KEY (recording_id) REFERENCES recordings(id) ON DELETE CASCADE;

ALTER TABLE ONLY join_requests
    ADD CONSTRAINT join_requests_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY join_requests
    ADD CONSTRAINT join_requests_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY loot_items
    ADD CONSTRAINT loot_items_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY loot_items
    ADD CONSTRAINT loot_items_claimed_by_fkey FOREIGN KEY (claimed_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY loot_items
    ADD CONSTRAINT loot_items_dropped_by_fkey FOREIGN KEY (dropped_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY lore_builds
    ADD CONSTRAINT lore_builds_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY lore_chunks
    ADD CONSTRAINT lore_chunks_source_id_fkey FOREIGN KEY (source_id) REFERENCES lore_sources(id) ON DELETE CASCADE;

ALTER TABLE ONLY lore_items
    ADD CONSTRAINT lore_items_build_id_fkey FOREIGN KEY (build_id) REFERENCES lore_builds(id) ON DELETE SET NULL;

ALTER TABLE ONLY lore_items
    ADD CONSTRAINT lore_items_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY lore_sources
    ADD CONSTRAINT lore_sources_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY lore_sources
    ADD CONSTRAINT lore_sources_media_id_fkey FOREIGN KEY (media_id) REFERENCES media_files(id) ON DELETE SET NULL;

ALTER TABLE ONLY media_files
    ADD CONSTRAINT media_files_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY memberships
    ADD CONSTRAINT memberships_active_character_id_fkey FOREIGN KEY (active_character_id) REFERENCES characters(id) ON DELETE SET NULL;

ALTER TABLE ONLY memberships
    ADD CONSTRAINT memberships_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY memberships
    ADD CONSTRAINT memberships_suspended_character_id_fkey FOREIGN KEY (suspended_character_id) REFERENCES characters(id) ON DELETE SET NULL;

ALTER TABLE ONLY memberships
    ADD CONSTRAINT memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY notes_chunk_cache
    ADD CONSTRAINT notes_chunk_cache_recording_id_fkey FOREIGN KEY (recording_id) REFERENCES recordings(id) ON DELETE CASCADE;

ALTER TABLE ONLY notifications
    ADD CONSTRAINT notifications_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY recall_index_state
    ADD CONSTRAINT recall_index_state_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY recall_lexemes
    ADD CONSTRAINT recall_lexemes_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY recall_marks
    ADD CONSTRAINT recall_marks_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY recall_passages
    ADD CONSTRAINT recall_passages_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY recall_passages
    ADD CONSTRAINT recall_passages_recording_id_fkey FOREIGN KEY (recording_id) REFERENCES recordings(id) ON DELETE CASCADE;

ALTER TABLE ONLY recording_consents
    ADD CONSTRAINT recording_consents_recording_id_fkey FOREIGN KEY (recording_id) REFERENCES recordings(id) ON DELETE CASCADE;

ALTER TABLE ONLY recording_events
    ADD CONSTRAINT recording_events_recording_id_fkey FOREIGN KEY (recording_id) REFERENCES recordings(id) ON DELETE CASCADE;

ALTER TABLE ONLY recording_tracks
    ADD CONSTRAINT recording_tracks_recording_id_fkey FOREIGN KEY (recording_id) REFERENCES recordings(id) ON DELETE CASCADE;

ALTER TABLE ONLY recordings
    ADD CONSTRAINT recordings_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY scenes
    ADD CONSTRAINT scenes_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY scheduled_sessions
    ADD CONSTRAINT scheduled_sessions_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY scheduled_sessions
    ADD CONSTRAINT scheduled_sessions_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE ONLY session_reads
    ADD CONSTRAINT session_reads_recording_id_fkey FOREIGN KEY (recording_id) REFERENCES recordings(id) ON DELETE CASCADE;

ALTER TABLE ONLY session_reads
    ADD CONSTRAINT session_reads_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY session_reminders
    ADD CONSTRAINT session_reminders_session_id_fkey FOREIGN KEY (session_id) REFERENCES scheduled_sessions(id) ON DELETE CASCADE;

ALTER TABLE ONLY session_rsvps
    ADD CONSTRAINT session_rsvps_session_id_fkey FOREIGN KEY (session_id) REFERENCES scheduled_sessions(id) ON DELETE CASCADE;

ALTER TABLE ONLY session_rsvps
    ADD CONSTRAINT session_rsvps_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sound_prefs
    ADD CONSTRAINT sound_prefs_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sound_takes
    ADD CONSTRAINT sound_takes_media_id_fkey FOREIGN KEY (media_id) REFERENCES media_files(id);

ALTER TABLE ONLY sound_takes
    ADD CONSTRAINT sound_takes_sound_id_fkey FOREIGN KEY (sound_id) REFERENCES sounds(id) ON DELETE CASCADE;

ALTER TABLE ONLY soundboards
    ADD CONSTRAINT soundboards_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY sounds
    ADD CONSTRAINT sounds_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ONLY summaries
    ADD CONSTRAINT summaries_recording_id_fkey FOREIGN KEY (recording_id) REFERENCES recordings(id) ON DELETE CASCADE;

ALTER TABLE ONLY transcript_segments
    ADD CONSTRAINT transcript_segments_track_id_fkey FOREIGN KEY (track_id) REFERENCES recording_tracks(id) ON DELETE CASCADE;

ALTER TABLE ONLY welcome_sends
    ADD CONSTRAINT welcome_sends_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE;

ALTER TABLE ONLY welcome_sends
    ADD CONSTRAINT welcome_sends_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

-- The two single-row tables.
INSERT INTO instance_settings (id) VALUES (1);
INSERT INTO instance_runtime (id) VALUES (1);
