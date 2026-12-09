ALTER TABLE discord_tickets ADD COLUMN transcript_message_id TEXT;
--> statement-breakpoint
ALTER TABLE discord_ticket_setup ADD COLUMN transcript_status TEXT;
--> statement-breakpoint
ALTER TABLE discord_ticket_setup ADD COLUMN transcript_check_after INTEGER NOT NULL DEFAULT 0;
