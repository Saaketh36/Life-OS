WITH inventory AS (
  SELECT
    COALESCE(sum(CASE WHEN COALESCE(metadata->>'size','') ~ '^[0-9]{1,12}$' THEN (metadata->>'size')::bigint ELSE 0 END),0)::bigint AS object_bytes,
    count(*)::bigint AS object_count,
    count(*) FILTER (WHERE COALESCE(metadata->>'size','') !~ '^[0-9]{1,12}$')::bigint AS unverifiable_objects
  FROM storage.objects
)
SELECT *,
  CASE WHEN object_bytes=0 AND object_count=0 AND unverifiable_objects=0 THEN 'PASS' ELSE 'FAIL' END AS empty_baseline
FROM inventory;
