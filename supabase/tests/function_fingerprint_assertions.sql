-- Regression checks for the narrowly scoped function-source fingerprint
-- normalization used by verify_manual_baseline_readonly.sql.
DO $test$
DECLARE
  v_lf text := E'begin\n  return 42;\nend;';
  v_crlf text := E'\r\nbegin\r\n  return 42;\r\nend;\r\n';
  v_line_end_space text := E'begin\n  return 42;  \nend;';
  v_literal_a text := 'begin return ''a  b''; end;';
  v_literal_b text := 'begin return ''a b''; end;';
  v_semantic_change text := E'begin\n  return 43;\nend;';
  v_norm_lf text;
  v_norm_crlf text;
  v_norm_literal_a text;
  v_norm_literal_b text;
  v_norm_semantic_change text;
BEGIN
  v_norm_lf := regexp_replace(regexp_replace(v_lf,E'\r\n?',E'\n','g'),E'^[[:space:]]+|[[:space:]]+$','','g');
  v_norm_crlf := regexp_replace(regexp_replace(v_crlf,E'\r\n?',E'\n','g'),E'^[[:space:]]+|[[:space:]]+$','','g');
  IF md5(v_norm_lf) <> md5(v_norm_crlf) THEN
    RAISE EXCEPTION 'Fingerprint normalization failed to ignore line endings and outer whitespace.';
  END IF;

  v_norm_literal_a := regexp_replace(regexp_replace(v_literal_a,E'\r\n?',E'\n','g'),E'^[[:space:]]+|[[:space:]]+$','','g');
  v_norm_literal_b := regexp_replace(regexp_replace(v_literal_b,E'\r\n?',E'\n','g'),E'^[[:space:]]+|[[:space:]]+$','','g');
  IF md5(v_norm_literal_a) = md5(v_norm_literal_b) THEN
    RAISE EXCEPTION 'Fingerprint normalization unexpectedly removed meaningful whitespace inside a string literal.';
  END IF;

  IF md5(v_norm_lf) = md5(regexp_replace(regexp_replace(v_line_end_space,E'\r\n?',E'\n','g'),E'^[[:space:]]+|[[:space:]]+$','','g')) THEN
    RAISE EXCEPTION 'Fingerprint normalization unexpectedly removed internal line-end whitespace.';
  END IF;

  v_norm_semantic_change := regexp_replace(regexp_replace(v_semantic_change,E'\r\n?',E'\n','g'),E'^[[:space:]]+|[[:space:]]+$','','g');
  IF md5(v_norm_lf) = md5(v_norm_semantic_change) THEN
    RAISE EXCEPTION 'Fingerprint normalization failed to detect a semantic source change.';
  END IF;
END
$test$;

SELECT 'PASS|function fingerprint normalization regression assertions';
