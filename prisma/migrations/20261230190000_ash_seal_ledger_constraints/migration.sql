ALTER TABLE "AshSealTransaction"
ADD CONSTRAINT "AshSealTransaction_direction_check"
CHECK ("direction" IN ('EARN', 'SPEND')),
ADD CONSTRAINT "AshSealTransaction_amount_check"
CHECK ("amount" > 0),
ADD CONSTRAINT "AshSealTransaction_balanceBefore_check"
CHECK ("balanceBefore" >= 0),
ADD CONSTRAINT "AshSealTransaction_balanceAfter_check"
CHECK ("balanceAfter" >= 0);
