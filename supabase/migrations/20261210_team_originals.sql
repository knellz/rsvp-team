-- Team page keeps the original files (Korey, 2026-12-10): allow PNG beside JPEG.
update storage.buckets set allowed_mime_types = array['image/jpeg','image/png'] where id = 'team-media';
