INSERT INTO service_catalog(name, description)
VALUES ('Nộp hồ sơ', 'Nộp bộ hồ sơ theo lịch hẹn')
ON CONFLICT (name) DO UPDATE SET active = true
WHERE NOT service_catalog.active;
