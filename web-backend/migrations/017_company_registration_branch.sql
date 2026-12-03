ALTER TABLE customers
  ADD COLUMN registered_branch text,
  ADD CONSTRAINT customers_company_registration_branch
    CHECK (registered_branch IS NULL OR (kind = 'BUSINESS' AND registered_branch IN ('HCM', 'HN')));
