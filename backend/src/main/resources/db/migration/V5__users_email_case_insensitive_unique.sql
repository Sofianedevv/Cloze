-- login looks emails up case-insensitively: two accounts differing only by case would make it ambiguous
CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email));
