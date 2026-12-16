using Microsoft.Data.Sqlite;
using System.Globalization;

sealed partial class ApplicationStore
{
    private readonly string connectionString;

    public ApplicationStore(string path)
    {
        connectionString = new SqliteConnectionStringBuilder { DataSource = path }.ToString();
        using var db = Open();
        using var transaction = db.BeginTransaction();
        using var command = db.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            SELECT COUNT(*) FROM pragma_table_info('applications')
            WHERE name = 'applied_on' AND "notnull" = 1
            """;
        var migrate = (long)command.ExecuteScalar()! != 0;
        if (migrate)
        {
            command.CommandText = "ALTER TABLE applications RENAME TO applications_before_optional_dates";
            command.ExecuteNonQuery();
        }
        command.CommandText = """
            CREATE TABLE IF NOT EXISTS applications (
                id INTEGER PRIMARY KEY,
                company TEXT NOT NULL,
                position TEXT NOT NULL,
                applied_on TEXT,
                status TEXT NOT NULL,
                linkedin_job_id TEXT UNIQUE
            )
            """;
        command.ExecuteNonQuery();
        if (migrate)
        {
            command.CommandText = """
                INSERT INTO applications (id, company, position, applied_on, status, linkedin_job_id)
                SELECT id, company, position, applied_on, status, linkedin_job_id
                FROM applications_before_optional_dates;
                DROP TABLE applications_before_optional_dates;
                """;
            command.ExecuteNonQuery();
        }
        command.CommandText = "SELECT COUNT(*) FROM pragma_table_info('applications') WHERE name = 'activity'";
        if ((long)command.ExecuteScalar()! == 0)
        {
            command.CommandText = "ALTER TABLE applications ADD COLUMN activity INTEGER NOT NULL DEFAULT 0";
            command.ExecuteNonQuery();
        }
        foreach (var column in new[] { "location", "work_mode" })
        {
            command.CommandText = $"SELECT COUNT(*) FROM pragma_table_info('applications') WHERE name = '{column}'";
            if ((long)command.ExecuteScalar()! != 0) continue;
            command.CommandText = $"ALTER TABLE applications ADD COLUMN {column} TEXT";
            command.ExecuteNonQuery();
        }
        transaction.Commit();
    }

    private static object DateValue(DateOnly? date) =>
        date.HasValue ? date.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : DBNull.Value;

    private SqliteConnection Open()
    {
        var db = new SqliteConnection(connectionString);
        db.Open();
        return db;
    }

    public List<JobApplication> List()
    {
        using var db = Open();
        return ReadJobs(db);
    }

    private static List<JobApplication> ReadJobs(SqliteConnection db, SqliteTransaction? transaction = null)
    {
        using var command = db.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            SELECT id, company, position, applied_on, status, linkedin_job_id, activity, location, work_mode
            FROM applications ORDER BY applied_on DESC, id DESC
            """;
        using var rows = command.ExecuteReader();
        var result = new List<JobApplication>();
        while (rows.Read())
            result.Add(new(rows.GetInt64(0), rows.GetString(1), rows.GetString(2),
                rows.IsDBNull(3) ? null : DateOnly.ParseExact(rows.GetString(3), "yyyy-MM-dd", CultureInfo.InvariantCulture),
                rows.GetString(4), rows.IsDBNull(5) ? null : rows.GetString(5), (LinkedInActivity)rows.GetInt32(6),
                rows.IsDBNull(7) ? null : rows.GetString(7), rows.IsDBNull(8) ? null : rows.GetString(8)));
        return result;
    }

    public bool Delete(DeleteRequest request)
    {
        using var db = Open();
        using var transaction = db.BeginTransaction();
        var current = ReadJobs(db, transaction);
        // Avoid deleting records changed or imported in another tab after confirmation.
        if (request.All ? !current.SequenceEqual(request.Jobs) : !current.Contains(request.Jobs[0]))
            return false;
        using var command = db.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = request.All ? "DELETE FROM applications" : "DELETE FROM applications WHERE id = $id";
        if (!request.All) command.Parameters.AddWithValue("$id", request.Jobs[0].Id);
        command.ExecuteNonQuery();
        transaction.Commit();
        return true;
    }

    private static void BindWorkplace(SqliteCommand command, string? location, string? workMode)
    {
        command.Parameters.AddWithValue("$location", string.IsNullOrWhiteSpace(location) ? DBNull.Value : location.Trim());
        command.Parameters.AddWithValue("$mode", (object?)workMode ?? DBNull.Value);
    }

    public JobApplication? Save(ApplicationInput input, long? id)
    {
        using var db = Open();
        using var command = db.CreateCommand();
        command.CommandText = id.HasValue ? """
            UPDATE applications SET company = $company, position = $position,
                applied_on = $date, status = $status, location = $location, work_mode = $mode
            WHERE id = $id RETURNING id, linkedin_job_id, activity
            """ : """
            INSERT INTO applications (company, position, applied_on, status, location, work_mode)
            VALUES ($company, $position, $date, $status, $location, $mode) RETURNING id, linkedin_job_id, activity
            """;
        if (id.HasValue) command.Parameters.AddWithValue("$id", id.Value);
        BindWorkplace(command, input.Location, input.WorkMode);
        command.Parameters.AddWithValue("$company", input.Company.Trim());
        command.Parameters.AddWithValue("$position", input.Position.Trim());
        command.Parameters.AddWithValue("$date", DateValue(input.AppliedOn));
        command.Parameters.AddWithValue("$status", input.Status);
        using var row = command.ExecuteReader();
        if (!row.Read()) return null;
        return new(row.GetInt64(0), input.Company.Trim(), input.Position.Trim(), input.AppliedOn,
            input.Status, row.IsDBNull(1) ? null : row.GetString(1), (LinkedInActivity)row.GetInt32(2),
            string.IsNullOrWhiteSpace(input.Location) ? null : input.Location.Trim(), input.WorkMode);
    }
}

