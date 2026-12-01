ALTER TABLE moderators ADD COLUMN hidden_from_rosters INTEGER NOT NULL DEFAULT 0 CHECK(hidden_from_rosters IN (0,1));
--> statement-breakpoint
ALTER TABLE former_moderators ADD COLUMN hidden_from_rosters INTEGER NOT NULL DEFAULT 0 CHECK(hidden_from_rosters IN (0,1));
--> statement-breakpoint
ALTER TABLE discord_tickets ADD COLUMN claim_event_id TEXT;
--> statement-breakpoint
ALTER TABLE moderators RENAME COLUMN profile_banner TO previous_profile_banner;
--> statement-breakpoint
ALTER TABLE moderators ADD COLUMN profile_banner TEXT CHECK(profile_banner IN ('forest','city','blood','mushroom','desert'));
--> statement-breakpoint
UPDATE moderators SET profile_banner=previous_profile_banner WHERE previous_profile_banner IS NOT NULL;
--> statement-breakpoint
ALTER TABLE former_moderators RENAME COLUMN profile_banner TO previous_profile_banner;
--> statement-breakpoint
ALTER TABLE former_moderators ADD COLUMN profile_banner TEXT CHECK(profile_banner IN ('forest','city','blood','mushroom','desert'));
--> statement-breakpoint
UPDATE former_moderators SET profile_banner=previous_profile_banner WHERE previous_profile_banner IS NOT NULL;
