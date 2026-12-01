CREATE TABLE package_whatsapp_refs (
  reference TEXT PRIMARY KEY,
  package_id TEXT NOT NULL,
  source TEXT NOT NULL,
  route TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX package_whatsapp_ref_expiry ON package_whatsapp_refs(expires_at);

ALTER TABLE enquiries ADD COLUMN intake TEXT NOT NULL DEFAULT 'website';
ALTER TABLE enquiries ADD COLUMN lead_source TEXT NOT NULL DEFAULT 'Unknown';
ALTER TABLE enquiries ADD COLUMN whatsapp_reference TEXT;
ALTER TABLE enquiries ADD COLUMN whatsapp_received_at TEXT;
ALTER TABLE enquiries ADD COLUMN whatsapp_route TEXT NOT NULL DEFAULT '';
ALTER TABLE enquiries ADD COLUMN first_replied_at TEXT;
ALTER TABLE enquiries ADD COLUMN qualification TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE enquiries ADD COLUMN quoted_at TEXT;
ALTER TABLE enquiries ADD COLUMN follow_up_at TEXT;
ALTER TABLE enquiries ADD COLUMN booked_at TEXT;
ALTER TABLE enquiries ADD COLUMN booking_reference TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX enquiries_whatsapp_ref ON enquiries(whatsapp_reference) WHERE whatsapp_reference IS NOT NULL;
CREATE INDEX enquiries_follow_up ON enquiries(follow_up_at) WHERE follow_up_at IS NOT NULL;
