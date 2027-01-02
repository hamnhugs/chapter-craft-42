export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      activity_events: {
        Row: {
          created_at: string
          event_type: string
          id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_type?: string
          id?: number
          user_id: string
        }
        Update: {
          created_at?: string
          event_type?: string
          id?: number
          user_id?: string
        }
        Relationships: []
      }
      admin_audit_log: {
        Row: {
          action: string
          admin_id: string
          created_at: string
          detail: NonNullable<Json>
          id: number
          target_id: string | null
          target_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_id: string
          created_at?: string
          detail?: NonNullable<Json>
          id?: number
          target_id?: string | null
          target_user_id?: string | null
        }
        Update: {
          action?: string
          admin_id?: string
          created_at?: string
          detail?: NonNullable<Json>
          id?: number
          target_id?: string | null
          target_user_id?: string | null
        }
        Relationships: []
      }
      agent_programs: {
        Row: {
          code: string
          created_at: string
          description: string
          fail_count: number
          id: string
          io_spec: NonNullable<Json>
          language: string
          last_run_at: string | null
          manifest: NonNullable<Json>
          name: string
          root_id: string | null
          run_count: number
          status: string
          superseded_by: string | null
          user_id: string
          verified_at: string | null
          verifier_fingerprint: string | null
          verifier_report: Json | null
          version: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description: string
          fail_count?: number
          id?: string
          io_spec?: NonNullable<Json>
          language: string
          last_run_at?: string | null
          manifest?: NonNullable<Json>
          name: string
          root_id?: string | null
          run_count?: number
          status?: string
          superseded_by?: string | null
          user_id: string
          verified_at?: string | null
          verifier_fingerprint?: string | null
          verifier_report?: Json | null
          version?: number
        }
        Update: {
          code?: string
          created_at?: string
          description?: string
          fail_count?: number
          id?: string
          io_spec?: NonNullable<Json>
          language?: string
          last_run_at?: string | null
          manifest?: NonNullable<Json>
          name?: string
          root_id?: string | null
          run_count?: number
          status?: string
          superseded_by?: string | null
          user_id?: string
          verified_at?: string | null
          verifier_fingerprint?: string | null
          verifier_report?: Json | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "agent_programs_root_id_fkey"
            columns: ["root_id"]
            isOneToOne: false
            referencedRelation: "agent_programs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_programs_superseded_by_fkey"
            columns: ["superseded_by"]
            isOneToOne: false
            referencedRelation: "agent_programs"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_tools: {
        Row: {
          code: string
          created_at: string
          description: string
          disabled_by_user: boolean
          entry_id: string | null
          fail_count: number
          id: string
          last_run_at: string | null
          manifest: NonNullable<Json>
          name: string
          root_id: string | null
          run_count: number
          status: string
          superseded_by: string | null
          tests: NonNullable<Json>
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description?: string
          disabled_by_user?: boolean
          entry_id?: string | null
          fail_count?: number
          id?: string
          last_run_at?: string | null
          manifest?: NonNullable<Json>
          name: string
          root_id?: string | null
          run_count?: number
          status?: string
          superseded_by?: string | null
          tests?: NonNullable<Json>
          user_id: string
          version?: number
        }
        Update: {
          code?: string
          created_at?: string
          description?: string
          disabled_by_user?: boolean
          entry_id?: string | null
          fail_count?: number
          id?: string
          last_run_at?: string | null
          manifest?: NonNullable<Json>
          name?: string
          root_id?: string | null
          run_count?: number
          status?: string
          superseded_by?: string | null
          tests?: NonNullable<Json>
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "agent_tools_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_tools_root_id_fkey"
            columns: ["root_id"]
            isOneToOne: false
            referencedRelation: "agent_tools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "agent_tools_superseded_by_fkey"
            columns: ["superseded_by"]
            isOneToOne: false
            referencedRelation: "agent_tools"
            referencedColumns: ["id"]
          },
        ]
      }
      announcement_receipts: {
        Row: {
          acknowledged_at: string | null
          announcement_id: string
          dismissed_at: string | null
          policy_version: number
          seen_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          announcement_id: string
          dismissed_at?: string | null
          policy_version?: number
          seen_at?: string
          user_id: string
        }
        Update: {
          acknowledged_at?: string | null
          announcement_id?: string
          dismissed_at?: string | null
          policy_version?: number
          seen_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcement_receipts_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      announcements: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          ends_at: string | null
          gif_alt: string
          gif_clickable: boolean
          gif_link_url: string | null
          gif_new_tab: boolean
          gif_url: string | null
          id: string
          is_active: boolean
          kind: string
          policy_version: number
          priority: number
          require_ack: boolean
          starts_at: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          created_by?: string | null
          ends_at?: string | null
          gif_alt?: string
          gif_clickable?: boolean
          gif_link_url?: string | null
          gif_new_tab?: boolean
          gif_url?: string | null
          id?: string
          is_active?: boolean
          kind?: string
          policy_version?: number
          priority?: number
          require_ack?: boolean
          starts_at?: string
          title?: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          ends_at?: string | null
          gif_alt?: string
          gif_clickable?: boolean
          gif_link_url?: string | null
          gif_new_tab?: boolean
          gif_url?: string | null
          id?: string
          is_active?: boolean
          kind?: string
          policy_version?: number
          priority?: number
          require_ack?: boolean
          starts_at?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      api_keys: {
        Row: {
          created_at: string
          id: string
          key_hash: string | null
          key_prefix: string | null
          label: string
          revoked_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          key_hash?: string | null
          key_prefix?: string | null
          label?: string
          revoked_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          key_hash?: string | null
          key_prefix?: string | null
          label?: string
          revoked_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      book_activity: {
        Row: {
          before_tracking: boolean
          book_id: string
          day: string
          device_id: string
          first_opened_at: string | null
          last_chat_at: string | null
          last_opened_at: string | null
          last_page: number | null
          listen_seconds: number
          opens: number
          read_seconds: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          before_tracking?: boolean
          book_id: string
          day: string
          device_id: string
          first_opened_at?: string | null
          last_chat_at?: string | null
          last_opened_at?: string | null
          last_page?: number | null
          listen_seconds?: number
          opens?: number
          read_seconds?: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          before_tracking?: boolean
          book_id?: string
          day?: string
          device_id?: string
          first_opened_at?: string | null
          last_chat_at?: string | null
          last_opened_at?: string | null
          last_page?: number | null
          listen_seconds?: number
          opens?: number
          read_seconds?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "book_activity_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
        ]
      }
      book_coverage: {
        Row: {
          book_id: string
          device_id: string
          marks: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book_id: string
          device_id: string
          marks?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Update: {
          book_id?: string
          device_id?: string
          marks?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "book_coverage_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
        ]
      }
      book_folders: {
        Row: {
          created_at: string
          id: string
          name: string
          sort_index: number
          summarized_at: string | null
          summary: string | null
          summary_model: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          sort_index?: number
          summarized_at?: string | null
          summary?: string | null
          summary_model?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          sort_index?: number
          summarized_at?: string | null
          summary?: string | null
          summary_model?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      book_highlights: {
        Row: {
          book_id: string
          chapter_id: string | null
          char_end: number | null
          char_start: number | null
          created_at: string
          id: string
          note: string | null
          page: number | null
          pos_end: number
          pos_start: number
          prefix: string
          quote: string
          suffix: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book_id: string
          chapter_id?: string | null
          char_end?: number | null
          char_start?: number | null
          created_at?: string
          id?: string
          note?: string | null
          page?: number | null
          pos_end: number
          pos_start: number
          prefix?: string
          quote: string
          suffix?: string
          user_id?: string
        }
        Update: {
          book_id?: string
          chapter_id?: string | null
          char_end?: number | null
          char_start?: number | null
          created_at?: string
          id?: string
          note?: string | null
          page?: number | null
          pos_end?: number
          pos_start?: number
          prefix?: string
          quote?: string
          suffix?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "book_highlights_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "book_highlights_chapter_id_fkey"
            columns: ["chapter_id"]
            isOneToOne: false
            referencedRelation: "chapters"
            referencedColumns: ["id"]
          },
        ]
      }
      book_keeps: {
        Row: {
          book_id: string
          keep_until: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book_id: string
          keep_until: string
          user_id?: string
        }
        Update: {
          book_id?: string
          keep_until?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "book_keeps_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
        ]
      }
      book_shelf_members: {
        Row: {
          book_id: string
          created_at: string
          folder_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book_id: string
          created_at?: string
          folder_id: string
          user_id: string
        }
        Update: {
          book_id?: string
          created_at?: string
          folder_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "book_shelf_members_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "book_shelf_members_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "book_folders"
            referencedColumns: ["id"]
          },
        ]
      }
      books: {
        Row: {
          category: string | null
          cover_image_url: string | null
          created_at: string
          deleted_at: string | null
          file_name: string
          id: string
          page_count: number
          source: string
          source_context: Json | null
          source_model: string | null
          summarized_at: string | null
          summary: string | null
          summary_model: string | null
          tags: string[]
          title: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          cover_image_url?: string | null
          created_at?: string
          deleted_at?: string | null
          file_name: string
          id?: string
          page_count?: number
          source?: string
          source_context?: Json | null
          source_model?: string | null
          summarized_at?: string | null
          summary?: string | null
          summary_model?: string | null
          tags?: string[]
          title: string
          user_id?: string | null
        }
        Update: {
          category?: string | null
          cover_image_url?: string | null
          created_at?: string
          deleted_at?: string | null
          file_name?: string
          id?: string
          page_count?: number
          source?: string
          source_context?: Json | null
          source_model?: string | null
          summarized_at?: string | null
          summary?: string | null
          summary_model?: string | null
          tags?: string[]
          title?: string
          user_id?: string | null
        }
        Relationships: []
      }
      chapters: {
        Row: {
          book_id: string
          created_at: string
          end_page: number
          gist: string | null
          id: string
          name: string
          start_page: number
          text_content: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          book_id: string
          created_at?: string
          end_page: number
          gist?: string | null
          id?: string
          name: string
          start_page: number
          text_content?: string
          user_id?: string | null
        }
        Update: {
          book_id?: string
          created_at?: string
          end_page?: number
          gist?: string | null
          id?: string
          name?: string
          start_page?: number
          text_content?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chapters_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_messages: {
        Row: {
          artifacts: Json | null
          book_id: string | null
          content: string
          created_at: string
          id: string
          images: Json | null
          role: string
          splats: Json | null
          tool_events: Json | null
          user_id: string
          videos: Json | null
        }
        ComputedFields: never
        Insert: {
          artifacts?: Json | null
          book_id?: string | null
          content?: string
          created_at?: string
          id?: string
          images?: Json | null
          role: string
          splats?: Json | null
          tool_events?: Json | null
          user_id: string
          videos?: Json | null
        }
        Update: {
          artifacts?: Json | null
          book_id?: string | null
          content?: string
          created_at?: string
          id?: string
          images?: Json | null
          role?: string
          splats?: Json | null
          tool_events?: Json | null
          user_id?: string
          videos?: Json | null
        }
        Relationships: []
      }
      cleanup_flags: {
        Row: {
          confidence: number
          created_at: string
          dismissed_at: string | null
          entry_id: string
          flagged_by: string
          id: string
          note: string | null
          reason: string
          user_id: string
          wiki_id: string | null
        }
        ComputedFields: never
        Insert: {
          confidence?: number
          created_at?: string
          dismissed_at?: string | null
          entry_id: string
          flagged_by?: string
          id?: string
          note?: string | null
          reason: string
          user_id: string
          wiki_id?: string | null
        }
        Update: {
          confidence?: number
          created_at?: string
          dismissed_at?: string | null
          entry_id?: string
          flagged_by?: string
          id?: string
          note?: string | null
          reason?: string
          user_id?: string
          wiki_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cleanup_flags_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cleanup_flags_wiki_id_fkey"
            columns: ["wiki_id"]
            isOneToOne: false
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
        ]
      }
      coin_ledger: {
        Row: {
          balance_after: number
          created_at: string
          delta: number
          id: string
          kind: string
          note: string | null
          ref: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance_after: number
          created_at?: string
          delta: number
          id?: string
          kind: string
          note?: string | null
          ref?: string | null
          user_id: string
        }
        Update: {
          balance_after?: number
          created_at?: string
          delta?: number
          id?: string
          kind?: string
          note?: string | null
          ref?: string | null
          user_id?: string
        }
        Relationships: []
      }
      coin_passes: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          kind: string
          starts_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          kind: string
          starts_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          kind?: string
          starts_at?: string
          user_id?: string
        }
        Relationships: []
      }
      coin_wallets: {
        Row: {
          balance: number
          lifetime_purchased: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          lifetime_purchased?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          lifetime_purchased?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      consolidation_queue: {
        Row: {
          created_at: string
          entry_id: string | null
          id: string
          pending_data: Json | null
          priority: number
          processed_at: string | null
          reason: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entry_id?: string | null
          id?: string
          pending_data?: Json | null
          priority?: number
          processed_at?: string | null
          reason: string
          user_id: string
        }
        Update: {
          created_at?: string
          entry_id?: string | null
          id?: string
          pending_data?: Json | null
          priority?: number
          processed_at?: string | null
          reason?: string
          user_id?: string
        }
        Relationships: []
      }
      contact_messages: {
        Row: {
          created_at: string
          done: boolean
          email: string
          id: string
          message: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          done?: boolean
          email: string
          id?: string
          message: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          done?: boolean
          email?: string
          id?: string
          message?: string
          user_id?: string | null
        }
        Relationships: []
      }
      conversation_memory: {
        Row: {
          id: string
          key_facts: NonNullable<Json>
          summary: string
          total_conversations: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          key_facts?: NonNullable<Json>
          summary?: string
          total_conversations?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          id?: string
          key_facts?: NonNullable<Json>
          summary?: string
          total_conversations?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      entry_bridges: {
        Row: {
          created_at: string
          entry_id: string
          id: string
          user_id: string
          wiki_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entry_id: string
          id?: string
          user_id: string
          wiki_id: string
        }
        Update: {
          created_at?: string
          entry_id?: string
          id?: string
          user_id?: string
          wiki_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "entry_bridges_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entry_bridges_wiki_id_fkey"
            columns: ["wiki_id"]
            isOneToOne: false
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
        ]
      }
      episodic_log: {
        Row: {
          created_at: string
          entry_count: number
          id: string
          key_facts: NonNullable<Json>
          session_id: string
          summary: string | null
          user_id: string
          wiki_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entry_count?: number
          id?: string
          key_facts?: NonNullable<Json>
          session_id: string
          summary?: string | null
          user_id: string
          wiki_id?: string | null
        }
        Update: {
          created_at?: string
          entry_count?: number
          id?: string
          key_facts?: NonNullable<Json>
          session_id?: string
          summary?: string | null
          user_id?: string
          wiki_id?: string | null
        }
        Relationships: []
      }
      generation_ledger: {
        Row: {
          cost_estimate: number | null
          created_at: string
          decided_at: string | null
          id: string
          kind: string
          master_id: string | null
          model: string
          output_id: string | null
          params: Json | null
          prompt_excerpt: string
          provider: string
          rejection_reason: string | null
          scene_id: string | null
          shot_number: string | null
          source_generation_id: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cost_estimate?: number | null
          created_at?: string
          decided_at?: string | null
          id?: string
          kind: string
          master_id?: string | null
          model?: string
          output_id?: string | null
          params?: Json | null
          prompt_excerpt?: string
          provider?: string
          rejection_reason?: string | null
          scene_id?: string | null
          shot_number?: string | null
          source_generation_id?: string | null
          status?: string
          user_id: string
        }
        Update: {
          cost_estimate?: number | null
          created_at?: string
          decided_at?: string | null
          id?: string
          kind?: string
          master_id?: string | null
          model?: string
          output_id?: string | null
          params?: Json | null
          prompt_excerpt?: string
          provider?: string
          rejection_reason?: string | null
          scene_id?: string | null
          shot_number?: string | null
          source_generation_id?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "generation_ledger_source_generation_id_fkey"
            columns: ["source_generation_id"]
            isOneToOne: false
            referencedRelation: "generation_ledger"
            referencedColumns: ["id"]
          },
        ]
      }
      image_attachments: {
        Row: {
          book_id: string | null
          caption: string
          created_at: string
          entry_id: string | null
          id: string
          kind: string
          mime: string
          model: string
          page: number | null
          phash: string | null
          prompt: string
          recall_last_session: string | null
          recall_last_shown_at: string | null
          recall_requested_count: number
          recall_shown_count: number
          recall_suppressed: boolean
          source_image_id: string | null
          storage_path: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book_id?: string | null
          caption?: string
          created_at?: string
          entry_id?: string | null
          id?: string
          kind?: string
          mime?: string
          model?: string
          page?: number | null
          phash?: string | null
          prompt?: string
          recall_last_session?: string | null
          recall_last_shown_at?: string | null
          recall_requested_count?: number
          recall_shown_count?: number
          recall_suppressed?: boolean
          source_image_id?: string | null
          storage_path: string
          user_id: string
        }
        Update: {
          book_id?: string | null
          caption?: string
          created_at?: string
          entry_id?: string | null
          id?: string
          kind?: string
          mime?: string
          model?: string
          page?: number | null
          phash?: string | null
          prompt?: string
          recall_last_session?: string | null
          recall_last_shown_at?: string | null
          recall_requested_count?: number
          recall_shown_count?: number
          recall_suppressed?: boolean
          source_image_id?: string | null
          storage_path?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "image_attachments_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "image_attachments_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "image_attachments_source_image_id_fkey"
            columns: ["source_image_id"]
            isOneToOne: false
            referencedRelation: "image_attachments"
            referencedColumns: ["id"]
          },
        ]
      }
      image_memories: {
        Row: {
          caption: string | null
          created_at: string
          embedding_v2: unknown
          height: number | null
          id: string
          mime_type: string | null
          ocr_text: string | null
          source: string
          source_message_id: string | null
          storage_path: string
          tags: string[] | null
          tsv: unknown
          updated_at: string
          user_id: string
          width: number | null
          wiki_id: string | null
        }
        ComputedFields: never
        Insert: {
          caption?: string | null
          created_at?: string
          embedding_v2?: unknown
          height?: number | null
          id?: string
          mime_type?: string | null
          ocr_text?: string | null
          source?: string
          source_message_id?: string | null
          storage_path: string
          tags?: string[] | null
          tsv?: never
          updated_at?: string
          user_id: string
          width?: number | null
          wiki_id?: string | null
        }
        Update: {
          caption?: string | null
          created_at?: string
          embedding_v2?: unknown
          height?: number | null
          id?: string
          mime_type?: string | null
          ocr_text?: string | null
          source?: string
          source_message_id?: string | null
          storage_path?: string
          tags?: string[] | null
          tsv?: never
          updated_at?: string
          user_id?: string
          width?: number | null
          wiki_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "image_memories_wiki_id_fkey"
            columns: ["wiki_id"]
            isOneToOne: false
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
        ]
      }
      incubator_entries: {
        Row: {
          cluster_id: string | null
          created_at: string
          embedding: unknown
          entry_id: string
          expires_at: string
          id: string
          reason: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cluster_id?: string | null
          created_at?: string
          embedding: unknown
          entry_id: string
          expires_at?: string
          id?: string
          reason?: string
          status?: string
          user_id: string
        }
        Update: {
          cluster_id?: string | null
          created_at?: string
          embedding?: unknown
          entry_id?: string
          expires_at?: string
          id?: string
          reason?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      knowledge_conflicts: {
        Row: {
          created_at: string
          entry_a: string
          entry_b: string
          id: string
          kind: string
          rationale: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entry_a: string
          entry_b: string
          id?: string
          kind?: string
          rationale?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          entry_a?: string
          entry_b?: string
          id?: string
          kind?: string
          rationale?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      knowledge_entries: {
        Row: {
          aliases: string[] | null
          archived: boolean
          atomicity_warning: string | null
          author: string | null
          confidence: number
          content: string
          created_at: string
          embedding: string | null
          embedding_768_model: string | null
          embedding_model: string | null
          embedding_v2: unknown
          encoding_strength: number | null
          entry_type: string
          folder: string
          hook: string | null
          id: string
          importance: number | null
          is_index: boolean
          last_retrieved_at: string | null
          linked_wiki_id: string | null
          locators: Json | null
          maturity: string
          next_review_at: string | null
          pending_changes: NonNullable<Json>
          retrieval_count: number
          review_count: number
          source_book_id: string | null
          storage_strength: number
          subject: string | null
          supersede_reason: string | null
          superseded_by: string | null
          surprise: number | null
          tags: string[]
          title: string
          tsv: unknown
          updated_at: string
          user_id: string
          valid_from: string | null
          valid_to: string | null
          vibrancy: number
          wiki_id: string | null
        }
        ComputedFields: never
        Insert: {
          aliases?: string[] | null
          archived?: boolean
          atomicity_warning?: string | null
          author?: string | null
          confidence?: number
          content?: string
          created_at?: string
          embedding?: string | null
          embedding_768_model?: string | null
          embedding_model?: string | null
          embedding_v2?: unknown
          encoding_strength?: number | null
          entry_type?: string
          folder?: string
          hook?: string | null
          id?: string
          importance?: number | null
          is_index?: boolean
          last_retrieved_at?: string | null
          linked_wiki_id?: string | null
          locators?: Json | null
          maturity?: string
          next_review_at?: string | null
          pending_changes?: NonNullable<Json>
          retrieval_count?: number
          review_count?: number
          source_book_id?: string | null
          storage_strength?: number
          subject?: string | null
          supersede_reason?: string | null
          superseded_by?: string | null
          surprise?: number | null
          tags?: string[]
          title: string
          tsv?: never
          updated_at?: string
          user_id: string
          valid_from?: string | null
          valid_to?: string | null
          vibrancy?: number
          wiki_id?: string | null
        }
        Update: {
          aliases?: string[] | null
          archived?: boolean
          atomicity_warning?: string | null
          author?: string | null
          confidence?: number
          content?: string
          created_at?: string
          embedding?: string | null
          embedding_768_model?: string | null
          embedding_model?: string | null
          embedding_v2?: unknown
          encoding_strength?: number | null
          entry_type?: string
          folder?: string
          hook?: string | null
          id?: string
          importance?: number | null
          is_index?: boolean
          last_retrieved_at?: string | null
          linked_wiki_id?: string | null
          locators?: Json | null
          maturity?: string
          next_review_at?: string | null
          pending_changes?: NonNullable<Json>
          retrieval_count?: number
          review_count?: number
          source_book_id?: string | null
          storage_strength?: number
          subject?: string | null
          supersede_reason?: string | null
          superseded_by?: string | null
          surprise?: number | null
          tags?: string[]
          title?: string
          tsv?: never
          updated_at?: string
          user_id?: string
          valid_from?: string | null
          valid_to?: string | null
          vibrancy?: number
          wiki_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_entries_linked_wiki_id_fkey"
            columns: ["linked_wiki_id"]
            isOneToOne: false
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_entries_source_book_id_fkey"
            columns: ["source_book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_entries_superseded_by_fkey"
            columns: ["superseded_by"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_entries_wiki_id_fkey"
            columns: ["wiki_id"]
            isOneToOne: false
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
        ]
      }
      library_librarian: {
        Row: {
          state: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          state?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Update: {
          state?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      master_assets: {
        Row: {
          assembly_tag: string
          banned_traits: string[]
          blueprint: Json | null
          created_at: string
          entry_id: string | null
          front_azimuth_deg: number
          hero_image_id: string | null
          id: string
          name: string
          negative_constraints: string[]
          palette: string[]
          ref_embeddings: Json | null
          splat_id: string | null
          style_lock: string
          tech_pack_text: string
          updated_at: string
          user_id: string
          view_image_ids: string[]
        }
        ComputedFields: never
        Insert: {
          assembly_tag?: string
          banned_traits?: string[]
          blueprint?: Json | null
          created_at?: string
          entry_id?: string | null
          front_azimuth_deg?: number
          hero_image_id?: string | null
          id?: string
          name: string
          negative_constraints?: string[]
          palette?: string[]
          ref_embeddings?: Json | null
          splat_id?: string | null
          style_lock?: string
          tech_pack_text?: string
          updated_at?: string
          user_id: string
          view_image_ids?: string[]
        }
        Update: {
          assembly_tag?: string
          banned_traits?: string[]
          blueprint?: Json | null
          created_at?: string
          entry_id?: string | null
          front_azimuth_deg?: number
          hero_image_id?: string | null
          id?: string
          name?: string
          negative_constraints?: string[]
          palette?: string[]
          ref_embeddings?: Json | null
          splat_id?: string | null
          style_lock?: string
          tech_pack_text?: string
          updated_at?: string
          user_id?: string
          view_image_ids?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "master_assets_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "master_assets_hero_image_id_fkey"
            columns: ["hero_image_id"]
            isOneToOne: false
            referencedRelation: "image_attachments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "master_assets_splat_id_fkey"
            columns: ["splat_id"]
            isOneToOne: false
            referencedRelation: "splat_generations"
            referencedColumns: ["id"]
          },
        ]
      }
      memory_graph: {
        Row: {
          created_at: string
          created_by: string
          edge_class: string | null
          id: string
          relationship: string
          source_entry_id: string
          target_entry_id: string
          user_id: string
          weight: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string
          edge_class?: string | null
          id?: string
          relationship?: string
          source_entry_id: string
          target_entry_id: string
          user_id: string
          weight?: number
        }
        Update: {
          created_at?: string
          created_by?: string
          edge_class?: string | null
          id?: string
          relationship?: string
          source_entry_id?: string
          target_entry_id?: string
          user_id?: string
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "memory_graph_source_entry_id_fkey"
            columns: ["source_entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memory_graph_target_entry_id_fkey"
            columns: ["target_entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      memory_sleep_runs: {
        Row: {
          created_at: string
          edge_ids: string[]
          hook_entry_ids: string[]
          id: string
          undone_at: string | null
          user_id: string
          wiki_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          edge_ids?: string[]
          hook_entry_ids?: string[]
          id?: string
          undone_at?: string | null
          user_id?: string
          wiki_id?: string | null
        }
        Update: {
          created_at?: string
          edge_ids?: string[]
          hook_entry_ids?: string[]
          id?: string
          undone_at?: string | null
          user_id?: string
          wiki_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "memory_sleep_runs_wiki_id_fkey"
            columns: ["wiki_id"]
            isOneToOne: false
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
        ]
      }
      notes: {
        Row: {
          book_id: string | null
          content: string
          created_at: string
          id: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book_id?: string | null
          content?: string
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          book_id?: string | null
          content?: string
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notes_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
        ]
      }
      production_scenes: {
        Row: {
          book_id: string | null
          chapter_index: number | null
          created_at: string
          entry_id: string | null
          id: string
          locked_at: string | null
          name: string
          plan: NonNullable<Json>
          slug: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book_id?: string | null
          chapter_index?: number | null
          created_at?: string
          entry_id?: string | null
          id?: string
          locked_at?: string | null
          name: string
          plan: NonNullable<Json>
          slug?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          book_id?: string | null
          chapter_index?: number | null
          created_at?: string
          entry_id?: string | null
          id?: string
          locked_at?: string | null
          name?: string
          plan?: NonNullable<Json>
          slug?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_scenes_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      program_approvals: {
        Row: {
          approved_at: string
          id: string
          program_id: string
          sha256: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string
          id?: string
          program_id: string
          sha256: string
          user_id: string
        }
        Update: {
          approved_at?: string
          id?: string
          program_id?: string
          sha256?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "program_approvals_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "agent_programs"
            referencedColumns: ["id"]
          },
        ]
      }
      program_cron_health: {
        Row: {
          id: boolean
          last_ok_at: string | null
          last_tick_at: string | null
          note: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          last_ok_at?: string | null
          last_tick_at?: string | null
          note?: string | null
        }
        Update: {
          id?: boolean
          last_ok_at?: string | null
          last_tick_at?: string | null
          note?: string | null
        }
        Relationships: []
      }
      program_disables: {
        Row: {
          disabled_at: string
          id: string
          name: string
          root_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          disabled_at?: string
          id?: string
          name: string
          root_id?: string | null
          user_id: string
        }
        Update: {
          disabled_at?: string
          id?: string
          name?: string
          root_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      program_runs: {
        Row: {
          created_at: string
          error: string | null
          exit_code: number | null
          id: string
          mode: string
          ms: number | null
          program_id: string | null
          progress_at: string | null
          progress_tail: string | null
          sha256: string | null
          status: string
          stderr_bytes: number | null
          stdout_bytes: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          exit_code?: number | null
          id?: string
          mode?: string
          ms?: number | null
          program_id?: string | null
          progress_at?: string | null
          progress_tail?: string | null
          sha256?: string | null
          status?: string
          stderr_bytes?: number | null
          stdout_bytes?: number | null
          user_id: string
        }
        Update: {
          created_at?: string
          error?: string | null
          exit_code?: number | null
          id?: string
          mode?: string
          ms?: number | null
          program_id?: string | null
          progress_at?: string | null
          progress_tail?: string | null
          sha256?: string | null
          status?: string
          stderr_bytes?: number | null
          stdout_bytes?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "program_runs_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: false
            referencedRelation: "agent_programs"
            referencedColumns: ["id"]
          },
        ]
      }
      program_schedules: {
        Row: {
          active_run_deadline: string | null
          active_run_id: string | null
          active_run_started_at: string | null
          created_at: string
          daily_at_minute: number | null
          enabled: boolean
          every_seconds: number | null
          fail_count: number
          id: string
          in_flight: boolean
          last_run_at: string | null
          last_tick_at: string | null
          lease_token: string | null
          lease_until: string | null
          max_runtime_s: number | null
          name: string
          next_run_at: string
          paused_reason: string | null
          pinned_sha256: string
          program_id: string
          root_id: string | null
          tz: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active_run_deadline?: string | null
          active_run_id?: string | null
          active_run_started_at?: string | null
          created_at?: string
          daily_at_minute?: number | null
          enabled?: boolean
          every_seconds?: number | null
          fail_count?: number
          id?: string
          in_flight?: boolean
          last_run_at?: string | null
          last_tick_at?: string | null
          lease_token?: string | null
          lease_until?: string | null
          max_runtime_s?: number | null
          name: string
          next_run_at: string
          paused_reason?: string | null
          pinned_sha256: string
          program_id: string
          root_id?: string | null
          tz?: string
          user_id: string
        }
        Update: {
          active_run_deadline?: string | null
          active_run_id?: string | null
          active_run_started_at?: string | null
          created_at?: string
          daily_at_minute?: number | null
          enabled?: boolean
          every_seconds?: number | null
          fail_count?: number
          id?: string
          in_flight?: boolean
          last_run_at?: string | null
          last_tick_at?: string | null
          lease_token?: string | null
          lease_until?: string | null
          max_runtime_s?: number | null
          name?: string
          next_run_at?: string
          paused_reason?: string | null
          pinned_sha256?: string
          program_id?: string
          root_id?: string | null
          tz?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "program_schedules_program_id_fkey"
            columns: ["program_id"]
            isOneToOne: true
            referencedRelation: "agent_programs"
            referencedColumns: ["id"]
          },
        ]
      }
      program_state: {
        Row: {
          epoch: number
          root_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          epoch?: number
          root_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          epoch?: number
          root_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      prompt_incubator_turns: {
        Row: {
          created_at: string
          embedding: string | null
          embedding_model: string | null
          expires_at: string
          gist: string
          id: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          embedding?: string | null
          embedding_model?: string | null
          expires_at?: string
          gist?: string
          id?: string
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          embedding?: string | null
          embedding_model?: string | null
          expires_at?: string
          gist?: string
          id?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      prompt_presets: {
        Row: {
          approved_at: string | null
          body: string
          book_id: string | null
          confident_threshold: number
          created_at: string
          embedding: string | null
          embedding_model: string | null
          id: string
          is_active: boolean
          name: string
          neuron_ids: string[]
          novelty_threshold: number
          origin: string
          routing_enabled: boolean
          scope: string
          tool_permissions: Json | null
          updated_at: string
          user_id: string
          when_to_use: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          body?: string
          book_id?: string | null
          confident_threshold?: number
          created_at?: string
          embedding?: string | null
          embedding_model?: string | null
          id?: string
          is_active?: boolean
          name: string
          neuron_ids?: string[]
          novelty_threshold?: number
          origin?: string
          routing_enabled?: boolean
          scope?: string
          tool_permissions?: Json | null
          updated_at?: string
          user_id: string
          when_to_use?: string
        }
        Update: {
          approved_at?: string | null
          body?: string
          book_id?: string | null
          confident_threshold?: number
          created_at?: string
          embedding?: string | null
          embedding_model?: string | null
          id?: string
          is_active?: boolean
          name?: string
          neuron_ids?: string[]
          novelty_threshold?: number
          origin?: string
          routing_enabled?: boolean
          scope?: string
          tool_permissions?: Json | null
          updated_at?: string
          user_id?: string
          when_to_use?: string
        }
        Relationships: []
      }
      prompt_proposals: {
        Row: {
          created_at: string
          id: string
          member_turn_ids: string[]
          proposed_body: string
          proposed_name: string
          rationale: string
          sample_gists: string[]
          status: string
          updated_at: string
          user_id: string
          when_to_use: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          member_turn_ids?: string[]
          proposed_body?: string
          proposed_name: string
          rationale?: string
          sample_gists?: string[]
          status?: string
          updated_at?: string
          user_id: string
          when_to_use?: string
        }
        Update: {
          created_at?: string
          id?: string
          member_turn_ids?: string[]
          proposed_body?: string
          proposed_name?: string
          rationale?: string
          sample_gists?: string[]
          status?: string
          updated_at?: string
          user_id?: string
          when_to_use?: string
        }
        Relationships: []
      }
      prompt_routing_decisions: {
        Row: {
          created_at: string
          final_prompt_id: string | null
          id: string
          novelty: number | null
          proposed_action: string
          proposed_prompt_id: string | null
          s_2nd: number | null
          s_active: number | null
          s_max: number | null
          user_corrected: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          final_prompt_id?: string | null
          id?: string
          novelty?: number | null
          proposed_action: string
          proposed_prompt_id?: string | null
          s_2nd?: number | null
          s_active?: number | null
          s_max?: number | null
          user_corrected?: boolean
          user_id: string
        }
        Update: {
          created_at?: string
          final_prompt_id?: string | null
          id?: string
          novelty?: number | null
          proposed_action?: string
          proposed_prompt_id?: string | null
          s_2nd?: number | null
          s_active?: number | null
          s_max?: number | null
          user_corrected?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prompt_routing_decisions_final_prompt_id_fkey"
            columns: ["final_prompt_id"]
            isOneToOne: false
            referencedRelation: "prompt_presets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prompt_routing_decisions_proposed_prompt_id_fkey"
            columns: ["proposed_prompt_id"]
            isOneToOne: false
            referencedRelation: "prompt_presets"
            referencedColumns: ["id"]
          },
        ]
      }
      recall_questions: {
        Row: {
          answer: string
          book_id: string
          chapter: string
          due_on: string | null
          id: string
          page: number
          question: string
          quote: string | null
          streak: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer: string
          book_id: string
          chapter: string
          due_on?: string | null
          id: string
          page: number
          question: string
          quote?: string | null
          streak?: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          answer?: string
          book_id?: string
          chapter?: string
          due_on?: string | null
          id?: string
          page?: number
          question?: string
          quote?: string | null
          streak?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recall_questions_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
        ]
      }
      reroute_suggestions: {
        Row: {
          created_at: string
          entry_id: string
          from_wiki_id: string
          id: string
          reason: string
          status: string
          to_wiki_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entry_id: string
          from_wiki_id: string
          id?: string
          reason?: string
          status?: string
          to_wiki_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          entry_id?: string
          from_wiki_id?: string
          id?: string
          reason?: string
          status?: string
          to_wiki_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reroute_suggestions_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reroute_suggestions_from_wiki_id_fkey"
            columns: ["from_wiki_id"]
            isOneToOne: false
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reroute_suggestions_to_wiki_id_fkey"
            columns: ["to_wiki_id"]
            isOneToOne: false
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
        ]
      }
      routing_decisions: {
        Row: {
          created_at: string
          entry_id: string
          final_wiki_id: string | null
          id: string
          novelty: number | null
          proposed_action: string
          proposed_wiki_id: string | null
          s_2nd: number | null
          s_active: number | null
          s_max: number | null
          user_corrected: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entry_id: string
          final_wiki_id?: string | null
          id?: string
          novelty?: number | null
          proposed_action: string
          proposed_wiki_id?: string | null
          s_2nd?: number | null
          s_active?: number | null
          s_max?: number | null
          user_corrected?: boolean
          user_id: string
        }
        Update: {
          created_at?: string
          entry_id?: string
          final_wiki_id?: string | null
          id?: string
          novelty?: number | null
          proposed_action?: string
          proposed_wiki_id?: string | null
          s_2nd?: number | null
          s_active?: number | null
          s_max?: number | null
          user_corrected?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "routing_decisions_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "routing_decisions_final_wiki_id_fkey"
            columns: ["final_wiki_id"]
            isOneToOne: false
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "routing_decisions_proposed_wiki_id_fkey"
            columns: ["proposed_wiki_id"]
            isOneToOne: false
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
        ]
      }
      splat_generations: {
        Row: {
          caption: string
          coord_system: string
          cost: number | null
          created_at: string
          entry_id: string | null
          error: string | null
          file_bytes: number | null
          format: string
          id: string
          mime: string
          model: string
          poster_path: string | null
          prompt: string
          provider: string
          request_id: string
          response_url: string | null
          source_image_id: string | null
          splat_count: number | null
          status: string
          status_url: string | null
          storage_path: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          caption?: string
          coord_system?: string
          cost?: number | null
          created_at?: string
          entry_id?: string | null
          error?: string | null
          file_bytes?: number | null
          format?: string
          id?: string
          mime?: string
          model?: string
          poster_path?: string | null
          prompt?: string
          provider?: string
          request_id: string
          response_url?: string | null
          source_image_id?: string | null
          splat_count?: number | null
          status?: string
          status_url?: string | null
          storage_path?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          caption?: string
          coord_system?: string
          cost?: number | null
          created_at?: string
          entry_id?: string | null
          error?: string | null
          file_bytes?: number | null
          format?: string
          id?: string
          mime?: string
          model?: string
          poster_path?: string | null
          prompt?: string
          provider?: string
          request_id?: string
          response_url?: string | null
          source_image_id?: string | null
          splat_count?: number | null
          status?: string
          status_url?: string | null
          storage_path?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "splat_generations_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "splat_generations_source_image_id_fkey"
            columns: ["source_image_id"]
            isOneToOne: false
            referencedRelation: "image_attachments"
            referencedColumns: ["id"]
          },
        ]
      }
      starter_settings: {
        Row: {
          enabled: boolean
          id: boolean
          model: string
          price_in: number
          price_out: number
          questions_each: number
          requests_each: number
          usd_each: number
          usd_month: number
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          id?: boolean
          model?: string
          price_in?: number
          price_out?: number
          questions_each?: number
          requests_each?: number
          usd_each?: number
          usd_month?: number
        }
        Update: {
          enabled?: boolean
          id?: boolean
          model?: string
          price_in?: number
          price_out?: number
          questions_each?: number
          requests_each?: number
          usd_each?: number
          usd_month?: number
        }
        Relationships: []
      }
      starter_usage: {
        Row: {
          created_at: string
          id: string
          question: boolean
          usd: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          question?: boolean
          usd?: number
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          question?: boolean
          usd?: number
          user_id?: string | null
        }
        Relationships: []
      }
      subject_progress: {
        Row: {
          id: string
          ingest_count: number
          interleave_unlocked_at: string | null
          started_at: string
          subject: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          ingest_count?: number
          interleave_unlocked_at?: string | null
          started_at?: string
          subject: string
          user_id: string
        }
        Update: {
          id?: string
          ingest_count?: number
          interleave_unlocked_at?: string | null
          started_at?: string
          subject?: string
          user_id?: string
        }
        Relationships: []
      }
      subscribers: {
        Row: {
          billing_issue: boolean
          created_at: string
          email: string
          grant_note: string | null
          granted_at: string | null
          granted_by_admin_id: string | null
          id: string
          plan: string
          stripe_customer_id: string | null
          subscribed: boolean
          subscription_end: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          billing_issue?: boolean
          created_at?: string
          email: string
          grant_note?: string | null
          granted_at?: string | null
          granted_by_admin_id?: string | null
          id?: string
          plan?: string
          stripe_customer_id?: string | null
          subscribed?: boolean
          subscription_end?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          billing_issue?: boolean
          created_at?: string
          email?: string
          grant_note?: string | null
          granted_at?: string | null
          granted_by_admin_id?: string | null
          id?: string
          plan?: string
          stripe_customer_id?: string | null
          subscribed?: boolean
          subscription_end?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      tool_approvals: {
        Row: {
          approved_at: string
          id: string
          sha256: string
          tool_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string
          id?: string
          sha256: string
          tool_id: string
          user_id: string
        }
        Update: {
          approved_at?: string
          id?: string
          sha256?: string
          tool_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tool_approvals_tool_id_fkey"
            columns: ["tool_id"]
            isOneToOne: false
            referencedRelation: "agent_tools"
            referencedColumns: ["id"]
          },
        ]
      }
      tool_runs: {
        Row: {
          capability_calls: NonNullable<Json>
          created_at: string
          error: string | null
          id: string
          ms: number | null
          sha256: string | null
          status: string
          tool_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          capability_calls?: NonNullable<Json>
          created_at?: string
          error?: string | null
          id?: string
          ms?: number | null
          sha256?: string | null
          status?: string
          tool_id?: string | null
          user_id: string
        }
        Update: {
          capability_calls?: NonNullable<Json>
          created_at?: string
          error?: string | null
          id?: string
          ms?: number | null
          sha256?: string | null
          status?: string
          tool_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tool_runs_tool_id_fkey"
            columns: ["tool_id"]
            isOneToOne: false
            referencedRelation: "agent_tools"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: number
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: number
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: number
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_settings: {
        Row: {
          access_all_neurons: boolean
          active_wiki_id: string | null
          active_wiki_ids: string[]
          auto_approve_tool_updates: boolean
          auto_catalog_on_upload: boolean
          auto_read_replies: boolean
          auto_show_memory_images: boolean
          burplexity_api_token: string | null
          chat_tool_permissions: NonNullable<Json>
          created_at: string
          custom_system_prompt: string | null
          deep_research_model: string | null
          fal_api_key: string | null
          gemini_api_key: string | null
          hands_free_tts_rate: number
          id: string
          image_extraction_model: string | null
          image_model_fallback: string | null
          image_model_primary: string | null
          image_quality: string | null
          image_safety_check: boolean
          image_size: string | null
          inworld_api_key: string
          inworld_delivery: string
          inworld_direction: string
          inworld_enabled: boolean
          inworld_model: string
          inworld_voice_id: string
          is_recording_mode: boolean
          lean_mode: string
          max_reply_sentences: number | null
          nvidia_api_key: string | null
          nvidia_key_last4: string | null
          openrouter_api_key: string | null
          program_runner_key_id: string | null
          program_runner_last4: string | null
          program_runner_signing_key: string | null
          program_runner_url: string | null
          prompt_plain_on_recall: boolean
          prompt_routing_enabled: boolean
          saved_image_models: NonNullable<Json>
          saved_models: Json | null
          saved_video_models: Json | null
          selected_model: string | null
          smart_filing_enabled: boolean
          splat_auto_fallback: boolean | null
          splat_click_to_activate: boolean | null
          splat_confirm_threshold: number | null
          splat_default_quality: string | null
          splat_max_file_mb: number | null
          splat_model_primary: string | null
          splat_monthly_quota: number | null
          studio_tools: string
          tavily_api_key: string | null
          trust_image_text: boolean
          tts_rate: number
          updated_at: string
          user_id: string
          utility_model: string | null
          vercel_api_key: string | null
          video_confirm_threshold: number | null
          video_default_aspect: string | null
          video_default_duration: number | null
          video_default_resolution: string | null
          video_generate_audio: boolean | null
          video_identity_scale: number | null
          video_model_primary: string | null
          video_motion_model: string | null
          video_qc_enabled: boolean | null
          vision_model: string | null
          voice_model: string | null
          wiki_model: string | null
        }
        ComputedFields: never
        Insert: {
          access_all_neurons?: boolean
          active_wiki_id?: string | null
          active_wiki_ids?: string[]
          auto_approve_tool_updates?: boolean
          auto_catalog_on_upload?: boolean
          auto_read_replies?: boolean
          auto_show_memory_images?: boolean
          burplexity_api_token?: string | null
          chat_tool_permissions?: NonNullable<Json>
          created_at?: string
          custom_system_prompt?: string | null
          deep_research_model?: string | null
          fal_api_key?: string | null
          gemini_api_key?: string | null
          hands_free_tts_rate?: number
          id?: string
          image_extraction_model?: string | null
          image_model_fallback?: string | null
          image_model_primary?: string | null
          image_quality?: string | null
          image_safety_check?: boolean
          image_size?: string | null
          inworld_api_key?: string
          inworld_delivery?: string
          inworld_direction?: string
          inworld_enabled?: boolean
          inworld_model?: string
          inworld_voice_id?: string
          is_recording_mode?: boolean
          lean_mode?: string
          max_reply_sentences?: number | null
          nvidia_api_key?: string | null
          nvidia_key_last4?: string | null
          openrouter_api_key?: string | null
          program_runner_key_id?: string | null
          program_runner_last4?: string | null
          program_runner_signing_key?: string | null
          program_runner_url?: string | null
          prompt_plain_on_recall?: boolean
          prompt_routing_enabled?: boolean
          saved_image_models?: NonNullable<Json>
          saved_models?: Json | null
          saved_video_models?: Json | null
          selected_model?: string | null
          smart_filing_enabled?: boolean
          splat_auto_fallback?: boolean | null
          splat_click_to_activate?: boolean | null
          splat_confirm_threshold?: number | null
          splat_default_quality?: string | null
          splat_max_file_mb?: number | null
          splat_model_primary?: string | null
          splat_monthly_quota?: number | null
          studio_tools?: string
          tavily_api_key?: string | null
          trust_image_text?: boolean
          tts_rate?: number
          updated_at?: string
          user_id: string
          utility_model?: string | null
          vercel_api_key?: string | null
          video_confirm_threshold?: number | null
          video_default_aspect?: string | null
          video_default_duration?: number | null
          video_default_resolution?: string | null
          video_generate_audio?: boolean | null
          video_identity_scale?: number | null
          video_model_primary?: string | null
          video_motion_model?: string | null
          video_qc_enabled?: boolean | null
          vision_model?: string | null
          voice_model?: string | null
          wiki_model?: string | null
        }
        Update: {
          access_all_neurons?: boolean
          active_wiki_id?: string | null
          active_wiki_ids?: string[]
          auto_approve_tool_updates?: boolean
          auto_catalog_on_upload?: boolean
          auto_read_replies?: boolean
          auto_show_memory_images?: boolean
          burplexity_api_token?: string | null
          chat_tool_permissions?: NonNullable<Json>
          created_at?: string
          custom_system_prompt?: string | null
          deep_research_model?: string | null
          fal_api_key?: string | null
          gemini_api_key?: string | null
          hands_free_tts_rate?: number
          id?: string
          image_extraction_model?: string | null
          image_model_fallback?: string | null
          image_model_primary?: string | null
          image_quality?: string | null
          image_safety_check?: boolean
          image_size?: string | null
          inworld_api_key?: string
          inworld_delivery?: string
          inworld_direction?: string
          inworld_enabled?: boolean
          inworld_model?: string
          inworld_voice_id?: string
          is_recording_mode?: boolean
          lean_mode?: string
          max_reply_sentences?: number | null
          nvidia_api_key?: string | null
          nvidia_key_last4?: string | null
          openrouter_api_key?: string | null
          program_runner_key_id?: string | null
          program_runner_last4?: string | null
          program_runner_signing_key?: string | null
          program_runner_url?: string | null
          prompt_plain_on_recall?: boolean
          prompt_routing_enabled?: boolean
          saved_image_models?: NonNullable<Json>
          saved_models?: Json | null
          saved_video_models?: Json | null
          selected_model?: string | null
          smart_filing_enabled?: boolean
          splat_auto_fallback?: boolean | null
          splat_click_to_activate?: boolean | null
          splat_confirm_threshold?: number | null
          splat_default_quality?: string | null
          splat_max_file_mb?: number | null
          splat_model_primary?: string | null
          splat_monthly_quota?: number | null
          studio_tools?: string
          tavily_api_key?: string | null
          trust_image_text?: boolean
          tts_rate?: number
          updated_at?: string
          user_id?: string
          utility_model?: string | null
          vercel_api_key?: string | null
          video_confirm_threshold?: number | null
          video_default_aspect?: string | null
          video_default_duration?: number | null
          video_default_resolution?: string | null
          video_generate_audio?: boolean | null
          video_identity_scale?: number | null
          video_model_primary?: string | null
          video_motion_model?: string | null
          video_qc_enabled?: boolean | null
          vision_model?: string | null
          voice_model?: string | null
          wiki_model?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "user_settings_active_wiki_id_fkey"
            columns: ["active_wiki_id"]
            isOneToOne: false
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
        ]
      }
      video_generations: {
        Row: {
          aspect_ratio: string | null
          assembly_instruction: string | null
          caption: string
          condition_mode: string | null
          cost: number | null
          created_at: string
          duration_s: number | null
          entry_id: string | null
          error: string | null
          has_audio: boolean | null
          id: string
          identity_scale: number | null
          job_id: string
          lock_palette: string[] | null
          master_id: string | null
          mime: string
          model: string
          motion_mode: string | null
          motion_video_id: string | null
          negative_constraints: string[] | null
          poster_path: string | null
          prompt: string
          provider: string
          qc: Json | null
          resolution: string | null
          source_image_ids: string[] | null
          source_splat_id: string | null
          status: string
          storage_path: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          aspect_ratio?: string | null
          assembly_instruction?: string | null
          caption?: string
          condition_mode?: string | null
          cost?: number | null
          created_at?: string
          duration_s?: number | null
          entry_id?: string | null
          error?: string | null
          has_audio?: boolean | null
          id?: string
          identity_scale?: number | null
          job_id: string
          lock_palette?: string[] | null
          master_id?: string | null
          mime?: string
          model?: string
          motion_mode?: string | null
          motion_video_id?: string | null
          negative_constraints?: string[] | null
          poster_path?: string | null
          prompt?: string
          provider?: string
          qc?: Json | null
          resolution?: string | null
          source_image_ids?: string[] | null
          source_splat_id?: string | null
          status?: string
          storage_path?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          aspect_ratio?: string | null
          assembly_instruction?: string | null
          caption?: string
          condition_mode?: string | null
          cost?: number | null
          created_at?: string
          duration_s?: number | null
          entry_id?: string | null
          error?: string | null
          has_audio?: boolean | null
          id?: string
          identity_scale?: number | null
          job_id?: string
          lock_palette?: string[] | null
          master_id?: string | null
          mime?: string
          model?: string
          motion_mode?: string | null
          motion_video_id?: string | null
          negative_constraints?: string[] | null
          poster_path?: string | null
          prompt?: string
          provider?: string
          qc?: Json | null
          resolution?: string | null
          source_image_ids?: string[] | null
          source_splat_id?: string | null
          status?: string
          storage_path?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "video_generations_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "video_generations_master_id_fkey"
            columns: ["master_id"]
            isOneToOne: false
            referencedRelation: "master_assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "video_generations_motion_video_id_fkey"
            columns: ["motion_video_id"]
            isOneToOne: false
            referencedRelation: "video_generations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "video_generations_source_splat_id_fkey"
            columns: ["source_splat_id"]
            isOneToOne: false
            referencedRelation: "splat_generations"
            referencedColumns: ["id"]
          },
        ]
      }
      video_jobs: {
        Row: {
          created_at: string
          error: string | null
          id: string
          metadata: Json | null
          pdf_url: string | null
          status: string
          title: string | null
          transcript: string | null
          updated_at: string
          user_id: string
          video_url: string
          word_count: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          id: string
          metadata?: Json | null
          pdf_url?: string | null
          status?: string
          title?: string | null
          transcript?: string | null
          updated_at?: string
          user_id: string
          video_url: string
          word_count?: number | null
        }
        Update: {
          created_at?: string
          error?: string | null
          id?: string
          metadata?: Json | null
          pdf_url?: string | null
          status?: string
          title?: string | null
          transcript?: string | null
          updated_at?: string
          user_id?: string
          video_url?: string
          word_count?: number | null
        }
        Relationships: []
      }
      wiki_centroids: {
        Row: {
          centroid: unknown
          confident_threshold: number
          entry_count: number
          last_recomputed_at: string
          name_embedding: unknown
          name_embedding_source: string | null
          novelty_threshold: number
          user_id: string
          wiki_id: string
        }
        ComputedFields: never
        Insert: {
          centroid: unknown
          confident_threshold?: number
          entry_count?: number
          last_recomputed_at?: string
          name_embedding?: unknown
          name_embedding_source?: string | null
          novelty_threshold?: number
          user_id: string
          wiki_id: string
        }
        Update: {
          centroid?: unknown
          confident_threshold?: number
          entry_count?: number
          last_recomputed_at?: string
          name_embedding?: unknown
          name_embedding_source?: string | null
          novelty_threshold?: number
          user_id?: string
          wiki_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wiki_centroids_wiki_id_fkey"
            columns: ["wiki_id"]
            isOneToOne: true
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
        ]
      }
      wiki_chain_members: {
        Row: {
          chain_id: string
          created_at: string
          position: number
          wiki_id: string
        }
        ComputedFields: never
        Insert: {
          chain_id: string
          created_at?: string
          position?: number
          wiki_id: string
        }
        Update: {
          chain_id?: string
          created_at?: string
          position?: number
          wiki_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wiki_chain_members_chain_id_fkey"
            columns: ["chain_id"]
            isOneToOne: false
            referencedRelation: "wiki_chains"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wiki_chain_members_wiki_id_fkey"
            columns: ["wiki_id"]
            isOneToOne: false
            referencedRelation: "wikis"
            referencedColumns: ["id"]
          },
        ]
      }
      wiki_chains: {
        Row: {
          cover_color: string
          created_at: string
          description: string
          id: string
          last_used_at: string | null
          name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cover_color?: string
          created_at?: string
          description?: string
          id?: string
          last_used_at?: string | null
          name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cover_color?: string
          created_at?: string
          description?: string
          id?: string
          last_used_at?: string | null
          name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      wiki_health_alerts: {
        Row: {
          created_at: string
          id: string
          kind: string
          rationale: string
          status: string
          suggestion: NonNullable<Json>
          updated_at: string
          user_id: string
          wiki_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          rationale?: string
          status?: string
          suggestion?: NonNullable<Json>
          updated_at?: string
          user_id: string
          wiki_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          rationale?: string
          status?: string
          suggestion?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          wiki_id?: string
        }
        Relationships: []
      }
      wiki_log: {
        Row: {
          created_at: string
          details: NonNullable<Json>
          entry_id: string | null
          id: string
          operation: string
          summary: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: NonNullable<Json>
          entry_id?: string | null
          id?: string
          operation: string
          summary?: string
          user_id: string
        }
        Update: {
          created_at?: string
          details?: NonNullable<Json>
          entry_id?: string | null
          id?: string
          operation?: string
          summary?: string
          user_id?: string
        }
        Relationships: []
      }
      wiki_proposals: {
        Row: {
          created_at: string
          id: string
          member_entry_ids: string[]
          proposed_name: string
          rationale: string
          sample_titles: string[]
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          member_entry_ids?: string[]
          proposed_name: string
          rationale?: string
          sample_titles?: string[]
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          member_entry_ids?: string[]
          proposed_name?: string
          rationale?: string
          sample_titles?: string[]
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      wiki_questions: {
        Row: {
          answer: string
          created_at: string
          entry_id: string
          id: string
          last_reviewed_at: string | null
          question: string
          times_reviewed: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer?: string
          created_at?: string
          entry_id: string
          id?: string
          last_reviewed_at?: string | null
          question: string
          times_reviewed?: number
          user_id: string
        }
        Update: {
          answer?: string
          created_at?: string
          entry_id?: string
          id?: string
          last_reviewed_at?: string | null
          question?: string
          times_reviewed?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wiki_questions_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "knowledge_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      wikis: {
        Row: {
          cover_color: string
          created_at: string
          description: string
          id: string
          is_default: boolean
          is_meta: boolean
          last_loaded_at: string | null
          name: string
          tags: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cover_color?: string
          created_at?: string
          description?: string
          id?: string
          is_default?: boolean
          is_meta?: boolean
          last_loaded_at?: string | null
          name: string
          tags?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          cover_color?: string
          created_at?: string
          description?: string
          id?: string
          is_default?: boolean
          is_meta?: boolean
          last_loaded_at?: string | null
          name?: string
          tags?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      workspace_items: {
        Row: {
          content: string
          created_at: string
          id: string
          kind: string
          meta: Json | null
          saved_to_library: boolean
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string
          created_at?: string
          id?: string
          kind: string
          meta?: Json | null
          saved_to_library?: boolean
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          kind?: string
          meta?: Json | null
          saved_to_library?: boolean
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      book_activity_totals: {
        Row: {
          before_tracking: boolean | null
          book_id: string | null
          device_id: string | null
          first_opened_at: string | null
          last_chat_at: string | null
          last_opened_at: string | null
          last_page: number | null
          listen_seconds: number | null
          opens: number | null
          read_seconds: number | null
          user_id: string | null
          week_seconds: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "book_activity_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "books"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      abort_async_program_run: {
        Args: { p_run_id: string; p_schedule_id: string }
        Returns: boolean
      }
      accessible_wiki_ids: { Args: { uid: string }; Returns: string[] }
      admin_contact_done: {
        Args: { _done: boolean; _id: string }
        Returns: undefined
      }
      admin_contact_messages: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          done: boolean
          email: string
          id: string
          message: string
        }[]
      }
      admin_delete_user: { Args: { _user_id: string }; Returns: undefined }
      admin_grant_lifetime: {
        Args: { _note?: string; _user_id: string }
        Returns: undefined
      }
      admin_list_all_wikis: {
        Args: Record<PropertyKey, never>
        Returns: {
          cover_color: string
          created_at: string
          description: string
          entry_count: number
          id: string
          is_default: boolean
          is_meta: boolean
          last_loaded_at: string
          name: string
          owner_email: string
          tags: string[]
          updated_at: string
          user_id: string
        }[]
      }
      admin_list_users: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          deep_research_model: string
          email: string
          granted_by_admin_id: string
          has_burplexity_token: boolean
          has_inworld_key: boolean
          has_openrouter_key: boolean
          id: string
          is_admin: boolean
          last_seen: string
          last_sign_in_at: string
          plan: string
          selected_model: string
          subscribed: boolean
          subscription_end: string
          visits_today: number
          visits_total: number
          voice_model: string
          wiki_model: string
        }[]
      }
      admin_list_wiki_entries: {
        Args: { _limit?: number; _wiki_id: string }
        Returns: {
          content: string
          created_at: string
          entry_type: string
          id: string
          tags: string[]
          title: string
        }[]
      }
      admin_revoke_lifetime: { Args: { _user_id: string }; Returns: undefined }
      admin_starter: {
        Args: Record<PropertyKey, never>
        Returns: {
          enabled: boolean
          people: number
          questions: number
          questions_each: number
          spent_month: number
          usd_month: number
        }[]
      }
      admin_starter_save: {
        Args: { _enabled: boolean; _questions_each: number; _usd_month: number }
        Returns: undefined
      }
      admin_update_user_settings: {
        Args: {
          _burplexity_api_token?: string
          _deep_research_model?: string
          _inworld_api_key?: string
          _openrouter_api_key?: string
          _selected_model?: string
          _user_id: string
          _voice_model?: string
          _wiki_model?: string
        }
        Returns: undefined
      }
      admin_user_daily_visits: {
        Args: { _days?: number; _user_id: string }
        Returns: {
          day: string
          visits: number
        }[]
      }
      app_open_access: { Args: Record<PropertyKey, never>; Returns: boolean }
      approve_program: {
        Args: {
          p_expected_sha256: string
          p_program_id: string
          p_state_disposition?: string
        }
        Returns: Json
      }
      approve_tool: {
        Args: { p_expected_sha256: string; p_tool_id: string }
        Returns: Json
      }
      autopause_program_schedule: {
        Args: { p_reason: string; p_schedule_id: string }
        Returns: undefined
      }
      begin_async_program_run: {
        Args: {
          p_deadline: string
          p_run_id: string
          p_schedule_id: string
          p_token: string
        }
        Returns: boolean
      }
      buy_pass: { Args: { _kind: string }; Returns: Json }
      claim_daily_coins: { Args: Record<PropertyKey, never>; Returns: Json }
      claim_due_schedules: {
        Args: { p_limit?: number }
        Returns: {
          lease_token: string
          program_id: string
          schedule_id: string
          tz: string
          user_id: string
        }[]
      }
      coin_apply: {
        Args: {
          _clamp?: boolean
          _delta: number
          _kind: string
          _note?: string
          _ref?: string
          _user_id: string
        }
        Returns: number
      }
      conflicts_for_wiki: {
        Args: { target_wiki_id: string }
        Returns: {
          created_at: string
          entry_a: string
          entry_b: string
          id: string
          kind: string
          rationale: string
          status: string
          updated_at: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "knowledge_conflicts"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      consolidation_queue_for_wiki: {
        Args: { target_wiki_id: string }
        Returns: {
          created_at: string
          entry_id: string | null
          id: string
          pending_data: Json | null
          priority: number
          processed_at: string | null
          reason: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "consolidation_queue"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      delete_entries_bulk: { Args: { entry_ids: string[] }; Returns: number }
      delete_my_account: { Args: { _check?: boolean }; Returns: undefined }
      delete_program_schedule: { Args: { p_program_id: string }; Returns: Json }
      dequeue_consolidation_batch: {
        Args: { p_batch_size?: number; p_user_id: string }
        Returns: {
          entry_id: string
          id: string
          pending_data: Json
          priority: number
          reason: string
        }[]
      }
      disable_program: { Args: { p_name: string }; Returns: Json }
      enqueue_consolidation_entries: {
        Args: {
          p_entry_ids: string[]
          p_priority?: number
          p_reason: string
          p_requeue_after?: string
        }
        Returns: number
      }
      entries_due_for_review: {
        Args: { _limit?: number; _wiki_id?: string }
        Returns: {
          content: string
          entry_type: string
          hook: string
          id: string
          locators: Json
          next_review_at: string
          review_count: number
          title: string
          wiki_id: string
        }[]
      }
      entries_for_wiki: {
        Args: { target_wiki_id: string }
        Returns: {
          aliases: string[] | null
          archived: boolean
          atomicity_warning: string | null
          author: string | null
          confidence: number
          content: string
          created_at: string
          embedding: string | null
          embedding_768_model: string | null
          embedding_model: string | null
          embedding_v2: unknown
          encoding_strength: number | null
          entry_type: string
          folder: string
          hook: string | null
          id: string
          importance: number | null
          is_index: boolean
          last_retrieved_at: string | null
          linked_wiki_id: string | null
          locators: Json | null
          maturity: string
          next_review_at: string | null
          pending_changes: NonNullable<Json>
          retrieval_count: number
          review_count: number
          source_book_id: string | null
          storage_strength: number
          subject: string | null
          supersede_reason: string | null
          superseded_by: string | null
          surprise: number | null
          tags: string[]
          title: string
          tsv: unknown
          updated_at: string
          user_id: string
          valid_from: string | null
          valid_to: string | null
          vibrancy: number
          wiki_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "knowledge_entries"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      entry_lineage: {
        Args: { _entry_id: string }
        Returns: {
          content: string
          depth: number
          entry_type: string
          id: string
          is_current: boolean
          supersede_reason: string
          superseded_by: string
          title: string
          valid_from: string
          valid_to: string
        }[]
      }
      entry_locators_merge: { Args: { _add: Json; _id: string }; Returns: Json }
      find_contradictions: {
        Args: { entry_id: string }
        Returns: {
          other_content: string
          other_id: string
          other_title: string
          relationship: string
        }[]
      }
      find_near_duplicates: {
        Args: { p_entry_ids: string[]; p_threshold?: number }
        Returns: {
          duplicate_of: string
          duplicate_title: string
          entry_id: string
          similarity: number
          wiki_id: string
        }[]
      }
      get_neighbors: {
        Args: { classes?: string[]; depth?: number; seed_ids: string[] }
        Returns: {
          content: string
          entry_id: string
          from_seed: string
          hop: number
          title: string
          via_edge_class: string
          via_relationship: string
        }[]
      }
      get_neighbors_v2: {
        Args: {
          classes?: string[]
          content_chars?: number
          depth?: number
          filter_wiki_ids?: string[]
          max_rows?: number
          query_embedding?: string
          seed_ids: string[]
        }
        Returns: {
          confidence: number
          content: string
          entry_id: string
          entry_type: string
          from_seed: string
          hop: number
          similarity: number
          title: string
          via_edge_class: string
          via_relationship: string
          vibrancy: number
          wiki_id: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hybrid_search_knowledge: {
        Args: {
          full_text_weight?: number
          match_count?: number
          query_embedding: string
          query_text: string
          rrf_k?: number
          semantic_weight?: number
        }
        Returns: {
          content: string
          entry_type: string
          id: string
          score: number
          source_book_id: string
          tags: string[]
          title: string
        }[]
      }
      hybrid_search_knowledge_v2: {
        Args: {
          active_embedding_model?: string
          filter_wiki_ids?: string[]
          full_text_weight?: number
          match_count?: number
          query_embedding?: string
          query_text: string
          rrf_k?: number
          semantic_weight?: number
        }
        Returns: {
          aliases: string[]
          author: string
          confidence: number
          content: string
          entry_type: string
          ft_match: boolean
          id: string
          locators: Json
          score: number
          similarity: number
          source_book_id: string
          tags: string[]
          title: string
          vibrancy: number
          wiki_id: string
        }[]
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      mark_cron_tick: {
        Args: { p_note?: string; p_ok: boolean }
        Returns: undefined
      }
      match_entry_neighbors: {
        Args: { p_count?: number; p_entry_id: string; p_wiki_id?: string }
        Returns: {
          content: string
          entry_type: string
          id: string
          similarity: number
          title: string
          vibrancy: number
        }[]
      }
      match_image_memories: {
        Args: {
          filter_wiki_id?: string
          match_count: number
          match_threshold: number
          query_embedding: unknown
        }
        Returns: {
          caption: string
          created_at: string
          id: string
          mime_type: string
          ocr_text: string
          similarity: number
          source: string
          storage_path: string
          tags: string[]
          wiki_id: string
        }[]
      }
      match_knowledge: {
        Args: {
          book_filter?: string
          match_count?: number
          query_embedding: string
        }
        Returns: {
          content: string
          entry_type: string
          id: string
          similarity: number
          source_book_id: string
          tags: string[]
          title: string
        }[]
      }
      match_knowledge_entries: {
        Args: {
          filter_wiki_ids?: string[]
          match_count: number
          match_threshold: number
          query_embedding: unknown
        }
        Returns: {
          confidence: number
          content: string
          entry_type: string
          id: string
          similarity: number
          source_book_id: string
          tags: string[]
          title: string
          wiki_id: string
        }[]
      }
      memory_edge_delete: {
        Args: { _source: string; _target: string }
        Returns: number
      }
      memory_edge_upsert: {
        Args: { _relationship: string; _source: string; _target: string }
        Returns: string
      }
      memory_entry_upsert: {
        Args: {
          _confidence: number
          _content: string
          _entry_type: string
          _id: string
          _tags: string[]
          _title: string
          _wiki_id: string
        }
        Returns: string
      }
      memory_graph_for_wiki: {
        Args: { target_wiki_id: string }
        Returns: {
          created_at: string
          created_by: string
          edge_class: string | null
          id: string
          relationship: string
          source_entry_id: string
          target_entry_id: string
          user_id: string
          weight: number
        }[]
        SetofOptions: {
          from: "*"
          to: "memory_graph"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      my_entitlements: { Args: Record<PropertyKey, never>; Returns: Json }
      my_wallet: { Args: Record<PropertyKey, never>; Returns: Json }
      pause_program_schedule: {
        Args: { p_enabled: boolean; p_program_id: string }
        Returns: Json
      }
      program_fingerprint: { Args: { p_program_id: string }; Returns: string }
      program_next_run_at: {
        Args: {
          p_daily_min: number
          p_every: number
          p_from: string
          p_tz: string
        }
        Returns: string
      }
      reclaim_schedule_lease: {
        Args: { p_schedule_id: string; p_token: string }
        Returns: boolean
      }
      record_review: {
        Args: { _entry_id: string; _recalled?: boolean }
        Returns: string
      }
      release_schedule_lease: {
        Args: { p_schedule_id: string; p_token: string }
        Returns: undefined
      }
      renormalize_vibrancy: {
        Args: { _target_mean?: number; _user_id: string; _wiki_id?: string }
        Returns: number
      }
      rerank_vibrancy: {
        Args: {
          p_ceil?: number
          p_decay?: number
          p_floor?: number
          p_user_id: string
        }
        Returns: number
      }
      scan_cleanup_flags: {
        Args: { target_wiki_id?: string }
        Returns: {
          added: number
          reason: string
        }[]
      }
      score_entry_against_wikis: {
        Args: { query_embedding: unknown }
        Returns: {
          confident_threshold: number
          novelty_threshold: number
          similarity: number
          wiki_id: string
        }[]
      }
      send_contact_message: {
        Args: { _email: string; _message: string }
        Returns: undefined
      }
      set_program_schedule: {
        Args: {
          p_daily_at_minute?: number
          p_every_seconds?: number
          p_max_runtime_s?: number
          p_program_id: string
          p_tz?: string
        }
        Returns: Json
      }
      settle_async_program_run: {
        Args: { p_ok: boolean; p_run_id: string; p_schedule_id: string }
        Returns: boolean
      }
      settle_program_schedule: {
        Args: { p_ok: boolean; p_schedule_id: string; p_token: string }
        Returns: undefined
      }
      starter_begin: {
        Args: { _question: boolean; _usd: number; _user_id: string }
        Returns: {
          usage_id: string
          why: string
        }[]
      }
      starter_left: {
        Args: { _user_id: string }
        Returns: {
          is_open: boolean
          questions_each: number
          questions_left: number
        }[]
      }
      starter_model: {
        Args: Record<PropertyKey, never>
        Returns: {
          model: string
          price_in: number
          price_out: number
        }[]
      }
      starter_settle: {
        Args: { _failed?: boolean; _usage_id: string; _usd: number }
        Returns: undefined
      }
      starter_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          is_open: boolean
          questions_each: number
          questions_left: number
        }[]
      }
      supersede_knowledge_entry: {
        Args: {
          _also_supersede?: string
          _new_content?: string
          _new_entry_type?: string
          _new_tags?: string[]
          _new_title?: string
          _old_id: string
          _reason?: string
        }
        Returns: string
      }
      sweep_orphan_cron_runs: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      tool_fingerprint: { Args: { p_tool_id: string }; Returns: string }
      touch_node_retrievals: {
        Args: { boost?: number; node_ids: string[] }
        Returns: undefined
      }
      undo_sleep_run: { Args: { _run_id: string }; Returns: boolean }
      upsert_wiki_health_alert: {
        Args: {
          p_kind: string
          p_rationale: string
          p_suggestion?: Json
          p_wiki_id: string
        }
        Returns: string
      }
    }
    Enums: {
      app_role: "admin" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
