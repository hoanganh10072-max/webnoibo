ALTER TABLE customers
  ADD COLUMN company_id uuid REFERENCES customers(id),
  ADD CONSTRAINT customers_company_personal
    CHECK (company_id IS NULL OR (kind = 'PERSONAL' AND company_id <> id));

CREATE INDEX customers_company_idx ON customers(company_id) WHERE company_id IS NOT NULL;
