-- Committee has a joint treasurer. is_admin() accepts any approved, in-term role except auditor,
-- so this role carries admin rights like the others.
alter type committee_role_type add value if not exists 'joint_treasurer' after 'treasurer';
