
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "companies": {
                  Row: {
                    "created_at": string,"employee_range": string | null,"id": string,"name": string,"phone": string | null,"status": string,"stripe_customer_id": string | null,"updated_at": string,"website": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"employee_range"?: string | null,"id"?: string,"name": string,"phone"?: string | null,"status"?: string,"stripe_customer_id"?: string | null,"updated_at"?: string,"website"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"employee_range"?: string | null,"id"?: string,"name"?: string,"phone"?: string | null,"status"?: string,"stripe_customer_id"?: string | null,"updated_at"?: string,"website"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"company_counties": {
                  Row: {
                    "company_id": string,"county_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"county_id": string
                  }
                  Update: {
                    "company_id"?: string,"county_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_counties_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_counties_county_id_fkey"
      columns: ["county_id"]
isOneToOne: false
      referencedRelation: "counties"
      referencedColumns: ["id"]
    }
                  ]
                },"company_memberships": {
                  Row: {
                    "company_id": string,"created_at": string,"role": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"role"?: string,"user_id": string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"role"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_memberships_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_memberships_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"company_specialties": {
                  Row: {
                    "company_id": string,"specialty": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"specialty": string
                  }
                  Update: {
                    "company_id"?: string,"specialty"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_specialties_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"counties": {
                  Row: {
                    "id": string,"is_live": boolean,"name": string,"state": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"is_live"?: boolean,"name": string,"state": string
                  }
                  Update: {
                    "id"?: string,"is_live"?: boolean,"name"?: string,"state"?: string
                  }
                  Relationships: [
                    
                  ]
                },"permit_edits": {
                  Row: {
                    "changes": NonNullable<Json>,"edited_at": string,"edited_by": string | null,"editor_email": string,"id": number,"permit_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changes": NonNullable<Json>,"edited_at"?: string,"edited_by"?: string | null,"editor_email"?: string,"id"?: never,"permit_id": string
                  }
                  Update: {
                    "changes"?: NonNullable<Json>,"edited_at"?: string,"edited_by"?: string | null,"editor_email"?: string,"id"?: never,"permit_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "permit_edits_edited_by_fkey"
      columns: ["edited_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "permit_edits_permit_id_fkey"
      columns: ["permit_id"]
isOneToOne: false
      referencedRelation: "permits"
      referencedColumns: ["id"]
    }
                  ]
                },"permits": {
                  Row: {
                    "address": string,"applicant": string,"city": string,"county_id": string,"created_at": string,"created_by": string | null,"description": string,"id": string,"issue_date": string,"issuing_authority": string,"permit_number": string,"project_type": string,"research_status": string,"search_text": string | null,"source_url": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address": string,"applicant"?: string,"city": string,"county_id": string,"created_at"?: string,"created_by"?: string | null,"description": string,"id"?: string,"issue_date": string,"issuing_authority": string,"permit_number": string,"project_type": string,"research_status"?: string,"search_text"?: never,"source_url": string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string,"applicant"?: string,"city"?: string,"county_id"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string,"id"?: string,"issue_date"?: string,"issuing_authority"?: string,"permit_number"?: string,"project_type"?: string,"research_status"?: string,"search_text"?: never,"source_url"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "permits_county_id_fkey"
      columns: ["county_id"]
isOneToOne: false
      referencedRelation: "counties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "permits_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_admins": {
                  Row: {
                    "created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "platform_admins_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"users": {
                  Row: {
                    "created_at": string,"email": string,"id": string,"name": string,"report_emails": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"id": string,"name"?: string,"report_emails"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"id"?: string,"name"?: string,"report_emails"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "create_my_company":
{ Args: { "p_company_name": string,"p_full_name": string }; Returns: string
                           },
"import_permits":
{ Args: { "p_commit": boolean,"p_rows": Json }; Returns: {
              "outcome": string,"row_number": number
            }[]
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
