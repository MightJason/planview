// Hand-written example plans in the shape Postgres produces. The numbers are made up
// but internally consistent, so the analysis on them is meaningful.

export const EXAMPLES = {
  "Slow report": [
    {
      Plan: {
        "Node Type": "Sort", "Startup Cost": 98200.1, "Total Cost": 98321.4, "Plan Rows": 512, "Plan Width": 64,
        "Actual Startup Time": 1840.2, "Actual Total Time": 1850.3, "Actual Rows": 48210, "Actual Loops": 1,
        "Sort Key": ["o.created_at DESC"], "Sort Method": "external merge", "Sort Space Used": 6120, "Sort Space Type": "Disk",
        Plans: [
          {
            "Node Type": "Hash Join", "Parent Relationship": "Outer", "Join Type": "Inner",
            "Startup Cost": 6000.0, "Total Cost": 97100.2, "Plan Rows": 512, "Plan Width": 64,
            "Actual Startup Time": 64.0, "Actual Total Time": 1702.8, "Actual Rows": 48210, "Actual Loops": 1,
            "Hash Cond": "(o.customer_id = c.id)",
            Plans: [
              {
                "Node Type": "Seq Scan", "Parent Relationship": "Outer", "Relation Name": "orders", Alias: "o",
                "Startup Cost": 0.0, "Total Cost": 92000.0, "Plan Rows": 520, "Plan Width": 40,
                "Actual Startup Time": 0.02, "Actual Total Time": 1580.4, "Actual Rows": 48210, "Actual Loops": 1,
                Filter: "((status = 'refunded'::text) AND (created_at > '2026-01-01'::date))", "Rows Removed by Filter": 2951790,
              },
              {
                "Node Type": "Hash", "Parent Relationship": "Inner", "Startup Cost": 3500.0, "Total Cost": 3500.0,
                "Plan Rows": 200000, "Plan Width": 28, "Actual Startup Time": 61.2, "Actual Total Time": 61.2,
                "Actual Rows": 200000, "Actual Loops": 1, "Hash Buckets": 262144, "Hash Batches": 1, "Peak Memory Usage": 13800,
                Plans: [
                  {
                    "Node Type": "Seq Scan", "Parent Relationship": "Outer", "Relation Name": "customers", Alias: "c",
                    "Startup Cost": 0.0, "Total Cost": 3500.0, "Plan Rows": 200000, "Plan Width": 28,
                    "Actual Startup Time": 0.01, "Actual Total Time": 32.5, "Actual Rows": 200000, "Actual Loops": 1,
                  },
                ],
              },
            ],
          },
        ],
      },
      "Planning Time": 0.9,
      "Execution Time": 1862.7,
    },
  ],

  "Nested loop gone wrong": [
    {
      Plan: {
        "Node Type": "Nested Loop", "Join Type": "Inner", "Startup Cost": 0.86, "Total Cost": 410.5, "Plan Rows": 30, "Plan Width": 48,
        "Actual Startup Time": 0.05, "Actual Total Time": 940.2, "Actual Rows": 36000, "Actual Loops": 1,
        Plans: [
          {
            "Node Type": "Index Scan", "Parent Relationship": "Outer", "Relation Name": "users", Alias: "u",
            "Index Name": "users_signup_idx", "Startup Cost": 0.43, "Total Cost": 40.1, "Plan Rows": 10, "Plan Width": 16,
            "Actual Startup Time": 0.02, "Actual Total Time": 18.4, "Actual Rows": 12000, "Actual Loops": 1,
            "Index Cond": "(signup_source = 'referral'::text)",
          },
          {
            "Node Type": "Index Scan", "Parent Relationship": "Inner", "Relation Name": "events", Alias: "e",
            "Index Name": "events_user_id_idx", "Startup Cost": 0.43, "Total Cost": 36.9, "Plan Rows": 3, "Plan Width": 32,
            "Actual Startup Time": 0.06, "Actual Total Time": 0.075, "Actual Rows": 3, "Actual Loops": 12000,
            "Index Cond": "(user_id = u.id)",
          },
        ],
      },
      "Planning Time": 0.4,
      "Execution Time": 951.6,
    },
  ],

  "Healthy query": [
    {
      Plan: {
        "Node Type": "Limit", "Startup Cost": 0.43, "Total Cost": 8.9, "Plan Rows": 20, "Plan Width": 72,
        "Actual Startup Time": 0.03, "Actual Total Time": 0.21, "Actual Rows": 20, "Actual Loops": 1,
        Plans: [
          {
            "Node Type": "Index Scan", "Parent Relationship": "Outer", "Relation Name": "orders", Alias: "orders",
            "Index Name": "orders_customer_created_idx", "Scan Direction": "Backward",
            "Startup Cost": 0.43, "Total Cost": 210.4, "Plan Rows": 480, "Plan Width": 72,
            "Actual Startup Time": 0.03, "Actual Total Time": 0.19, "Actual Rows": 20, "Actual Loops": 1,
            "Index Cond": "(customer_id = 4821)",
          },
        ],
      },
      "Planning Time": 0.2,
      "Execution Time": 0.25,
    },
  ],
};
