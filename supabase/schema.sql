-- ============================================================================
-- NSTA Hybrid Database Schema for Supabase (PostgreSQL)
-- Run this entire script ONCE inside:
--   Supabase Dashboard -> SQL Editor -> New Query -> Paste & Click "Run"
--
-- Purpose: Offloads heavy read/write workloads (chapters, MCQs, syllabus,
-- test results, history, score logs, heartbeats, activity & AI logs) from
-- Firebase Firestore to Supabase so Firebase stays well under free quotas.
-- ============================================================================

-- 1. Study Content / Chapters (biggest Firestore read saver)
CREATE TABLE IF NOT EXISTS public.nsta_content_data (
  id TEXT PRIMARY KEY,
  board TEXT,
  class_level TEXT,
  subject TEXT,
  lesson TEXT,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_nsta_content_board_class ON public.nsta_content_data (board, class_level);
CREATE INDEX IF NOT EXISTS idx_nsta_content_updated ON public.nsta_content_data (updated_at DESC);

-- 2. MCQ Lessons
CREATE TABLE IF NOT EXISTS public.nsta_mcq_lessons (
  id TEXT PRIMARY KEY,
  title TEXT,
  subject TEXT,
  class_level TEXT,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_nsta_mcq_updated ON public.nsta_mcq_lessons (updated_at DESC);

-- 3. Custom Syllabus
CREATE TABLE IF NOT EXISTS public.nsta_custom_syllabus (
  id TEXT PRIMARY KEY,
  chapters JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Student Test Results (biggest Firestore write saver)
CREATE TABLE IF NOT EXISTS public.nsta_test_results (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  score INTEGER DEFAULT 0,
  total INTEGER DEFAULT 0,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_nsta_test_results_user ON public.nsta_test_results (user_id, created_at DESC);

-- 5. User History / Saved Notes
CREATE TABLE IF NOT EXISTS public.nsta_user_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  item_type TEXT DEFAULT 'revision',
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_nsta_user_history_user ON public.nsta_user_history (user_id, created_at DESC);

-- 6. User Score Logs
CREATE TABLE IF NOT EXISTS public.nsta_score_logs (
  user_id TEXT PRIMARY KEY,
  log JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. User Activity Heartbeat (replaces frequent Firestore user doc writes)
CREATE TABLE IF NOT EXISTS public.nsta_user_status (
  user_id TEXT PRIMARY KEY,
  last_active_time TEXT NOT NULL,
  current_activity TEXT,
  daily_study_seconds INTEGER,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_nsta_user_status_updated ON public.nsta_user_status (updated_at DESC);

-- 8. Public Activity Feed
CREATE TABLE IF NOT EXISTS public.nsta_public_activity (
  id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_nsta_public_activity_created ON public.nsta_public_activity (created_at DESC);

-- 9. Universal Analysis Logs
CREATE TABLE IF NOT EXISTS public.nsta_universal_analysis (
  id TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_nsta_universal_analysis_created ON public.nsta_universal_analysis (created_at DESC);

-- 10. AI Interactions Logs
CREATE TABLE IF NOT EXISTS public.nsta_ai_interactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_nsta_ai_interactions_user ON public.nsta_ai_interactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_nsta_ai_interactions_created ON public.nsta_ai_interactions (created_at DESC);

-- 11. Messenger Call Sessions (active ringing & session state sync)
CREATE TABLE IF NOT EXISTS public.nsta_call_sessions (
  id TEXT PRIMARY KEY,
  room_name TEXT NOT NULL,
  caller_id TEXT NOT NULL,
  caller_name TEXT,
  caller_photo TEXT,
  callee_id TEXT,
  callee_name TEXT,
  group_id TEXT,
  group_name TEXT,
  call_type TEXT NOT NULL DEFAULT 'audio',
  status TEXT NOT NULL DEFAULT 'ringing',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_nsta_call_sessions_callee ON public.nsta_call_sessions (callee_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_nsta_call_sessions_caller ON public.nsta_call_sessions (caller_id, updated_at DESC);

-- 12. Messenger Call Logs (persistent Audio & Video Call History)
CREATE TABLE IF NOT EXISTS public.nsta_call_logs (
  id TEXT PRIMARY KEY,
  room_name TEXT NOT NULL,
  caller_id TEXT NOT NULL,
  caller_name TEXT,
  callee_id TEXT,
  callee_name TEXT,
  group_id TEXT,
  group_name TEXT,
  call_type TEXT NOT NULL DEFAULT 'audio',
  status TEXT NOT NULL DEFAULT 'ended',
  duration_sec INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_nsta_call_logs_caller ON public.nsta_call_logs (caller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_nsta_call_logs_callee ON public.nsta_call_logs (callee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_nsta_call_logs_group ON public.nsta_call_logs (group_id, created_at DESC);

-- ============================================================================
-- Row Level Security (RLS) Setup
-- Since user authentication runs via Firebase Auth, these hybrid offload tables
-- enable RLS and allow the NSTA app (anon role) to read/write offload records
-- while blocking direct schema modifications.
-- ============================================================================
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'nsta_content_data',
    'nsta_mcq_lessons',
    'nsta_custom_syllabus',
    'nsta_test_results',
    'nsta_user_history',
    'nsta_score_logs',
    'nsta_user_status',
    'nsta_public_activity',
    'nsta_universal_analysis',
    'nsta_ai_interactions',
    'nsta_call_sessions',
    'nsta_call_logs'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "nsta_app_read" ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "nsta_app_insert" ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "nsta_app_update" ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "nsta_app_delete" ON public.%I;', tbl);

    EXECUTE format('CREATE POLICY "nsta_app_read" ON public.%I FOR SELECT TO anon, authenticated USING (true);', tbl);
    EXECUTE format('CREATE POLICY "nsta_app_insert" ON public.%I FOR INSERT TO anon, authenticated WITH CHECK (true);', tbl);
    EXECUTE format('CREATE POLICY "nsta_app_update" ON public.%I FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);', tbl);
    EXECUTE format('CREATE POLICY "nsta_app_delete" ON public.%I FOR DELETE TO anon, authenticated USING (true);', tbl);
  END LOOP;
END $$;

-- ============================================================================
-- 13. Fast Cloud Media Storage Bucket (Images, Videos, Audio, PDFs)
-- ============================================================================
DO $$
BEGIN
  INSERT INTO storage.buckets (id, name, public, file_size_limit)
  VALUES ('nsta-media', 'nsta-media', true, 104857600)
  ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 104857600;

  DROP POLICY IF EXISTS "nsta_media_read" ON storage.objects;
  DROP POLICY IF EXISTS "nsta_media_insert" ON storage.objects;
  DROP POLICY IF EXISTS "nsta_media_update" ON storage.objects;
  DROP POLICY IF EXISTS "nsta_media_delete" ON storage.objects;

  CREATE POLICY "nsta_media_read" ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'nsta-media');
  CREATE POLICY "nsta_media_insert" ON storage.objects FOR INSERT TO anon, authenticated WITH CHECK (bucket_id = 'nsta-media');
  CREATE POLICY "nsta_media_update" ON storage.objects FOR UPDATE TO anon, authenticated USING (bucket_id = 'nsta-media') WITH CHECK (bucket_id = 'nsta-media');
  CREATE POLICY "nsta_media_delete" ON storage.objects FOR DELETE TO anon, authenticated USING (bucket_id = 'nsta-media');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

