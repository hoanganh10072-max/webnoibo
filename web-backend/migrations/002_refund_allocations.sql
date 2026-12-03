CREATE TABLE refund_allocations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), refund_id uuid NOT NULL REFERENCES refunds, service_id uuid NOT NULL REFERENCES case_services, amount bigint NOT NULL CHECK(amount>0), UNIQUE(refund_id,service_id));
CREATE TRIGGER immutable_refund_allocations BEFORE UPDATE OR DELETE ON refund_allocations FOR EACH ROW EXECUTE FUNCTION prevent_mutation();
