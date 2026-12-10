-- Remaining committee offices. Like the other non-auditor roles, these carry admin rights via is_admin().
alter type committee_role_type add value if not exists 'joint_secretary' after 'secretary';
alter type committee_role_type add value if not exists 'founder_president' after 'president';
