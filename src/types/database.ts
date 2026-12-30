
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
            "assignment_events": {
                  Row: {
                    "actor_email": string,"actor_id": string | null,"at": string,"company_id": string,"id": number,"kind": string,"lead_id": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"company_id": string,"id"?: never,"kind": string,"lead_id": string,"reason"?: string
                  }
                  Update: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"company_id"?: string,"id"?: never,"kind"?: string,"lead_id"?: string,"reason"?: string
                  }
                  Relationships: [
                    
                  ]
                },"billing_flags": {
                  Row: {
                    "at": string,"company_id": string,"detail": string,"id": number,"kind": string,"ref": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"company_id": string,"detail"?: string,"id"?: never,"kind": string,"ref": string
                  }
                  Update: {
                    "at"?: string,"company_id"?: string,"detail"?: string,"id"?: never,"kind"?: string,"ref"?: string
                  }
                  Relationships: [
                    
                  ]
                },"billing_periods": {
                  Row: {
                    "as_of": string,"charged_cents": number,"company_id": string,"created_at": string,"disputed": boolean,"ends_at": string,"id": string,"paid_at": string | null,"payment_intent_id": string | null,"plan_cents": number,"refunded_cents": number,"starts_at": string,"status": string,"stripe_invoice_id": string | null,"stripe_subscription_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "as_of"?: string,"charged_cents"?: number,"company_id": string,"created_at"?: string,"disputed"?: boolean,"ends_at": string,"id"?: string,"paid_at"?: string | null,"payment_intent_id"?: string | null,"plan_cents": number,"refunded_cents"?: number,"starts_at": string,"status": string,"stripe_invoice_id"?: string | null,"stripe_subscription_id"?: string | null
                  }
                  Update: {
                    "as_of"?: string,"charged_cents"?: number,"company_id"?: string,"created_at"?: string,"disputed"?: boolean,"ends_at"?: string,"id"?: string,"paid_at"?: string | null,"payment_intent_id"?: string | null,"plan_cents"?: number,"refunded_cents"?: number,"starts_at"?: string,"status"?: string,"stripe_invoice_id"?: string | null,"stripe_subscription_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"business_candidates": {
                  Row: {
                    "business_id": string,"created_at": string,"created_by": string | null,"decided_at": string | null,"decided_by": string | null,"id": string,"note": string,"permit_id": string,"role": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"note"?: string,"permit_id": string,"role"?: string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "business_id"?: string,"created_at"?: string,"created_by"?: string | null,"decided_at"?: string | null,"decided_by"?: string | null,"id"?: string,"note"?: string,"permit_id"?: string,"role"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "business_candidates_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "business_candidates_permit_id_fkey"
      columns: ["permit_id"]
isOneToOne: false
      referencedRelation: "permits"
      referencedColumns: ["id"]
    }
                  ]
                },"business_contacts": {
                  Row: {
                    "business_id": string,"created_at": string,"created_by": string | null,"erased_at": string | null,"flag": string,"flag_reason": string,"id": string,"job_title": string,"kind": string,"permit_id": string | null,"person_id": string | null,"role": string,"updated_at": string,"value": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"created_at"?: string,"created_by"?: string | null,"erased_at"?: string | null,"flag"?: string,"flag_reason"?: string,"id"?: string,"job_title"?: string,"kind": string,"permit_id"?: string | null,"person_id"?: string | null,"role"?: string,"updated_at"?: string,"value": string
                  }
                  Update: {
                    "business_id"?: string,"created_at"?: string,"created_by"?: string | null,"erased_at"?: string | null,"flag"?: string,"flag_reason"?: string,"id"?: string,"job_title"?: string,"kind"?: string,"permit_id"?: string | null,"person_id"?: string | null,"role"?: string,"updated_at"?: string,"value"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "business_contacts_business_id_fkey"
      columns: ["business_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "business_contacts_permit_id_fkey"
      columns: ["permit_id"]
isOneToOne: false
      referencedRelation: "permits"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "business_contacts_person_id_fkey"
      columns: ["person_id"]
isOneToOne: false
      referencedRelation: "business_contacts"
      referencedColumns: ["id"]
    }
                  ]
                },"businesses": {
                  Row: {
                    "created_at": string,"created_by": string | null,"domain": string | null,"id": string,"legal_name": string,"merged_into_id": string | null,"name": string,"other_names": (string)[],"updated_at": string,"website": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"domain"?: never,"id"?: string,"legal_name"?: string,"merged_into_id"?: string | null,"name": string,"other_names"?: (string)[],"updated_at"?: string,"website"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"domain"?: never,"id"?: string,"legal_name"?: string,"merged_into_id"?: string | null,"name"?: string,"other_names"?: (string)[],"updated_at"?: string,"website"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "businesses_merged_into_id_fkey"
      columns: ["merged_into_id"]
isOneToOne: false
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"candidate_evidence": {
                  Row: {
                    "added_at": string,"added_by": string | null,"candidate_id": string,"checked_address": string,"id": string,"kind": string,"names_address": boolean,"names_unit": boolean,"observed_on": string,"source_url": string,"statement": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"added_by"?: string | null,"candidate_id": string,"checked_address": string,"id"?: string,"kind": string,"names_address"?: boolean,"names_unit"?: boolean,"observed_on": string,"source_url"?: string,"statement": string
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string | null,"candidate_id"?: string,"checked_address"?: string,"id"?: string,"kind"?: string,"names_address"?: boolean,"names_unit"?: boolean,"observed_on"?: string,"source_url"?: string,"statement"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "candidate_evidence_candidate_id_fkey"
      columns: ["candidate_id"]
isOneToOne: false
      referencedRelation: "business_candidates"
      referencedColumns: ["id"]
    }
                  ]
                },"companies": {
                  Row: {
                    "blocked_at": string | null,"created_at": string,"employee_range": string | null,"id": string,"name": string,"onboarded_at": string | null,"phone": string | null,"stripe_customer_id": string | null,"updated_at": string,"website": string | null,"account_status": string | null,"company_search": string | null
                  }
                  ComputedFields: "account_status" | "company_search"
                  Insert: {
                    "blocked_at"?: string | null,"created_at"?: string,"employee_range"?: string | null,"id"?: string,"name": string,"onboarded_at"?: string | null,"phone"?: string | null,"stripe_customer_id"?: string | null,"updated_at"?: string,"website"?: string | null
                  }
                  Update: {
                    "blocked_at"?: string | null,"created_at"?: string,"employee_range"?: string | null,"id"?: string,"name"?: string,"onboarded_at"?: string | null,"phone"?: string | null,"stripe_customer_id"?: string | null,"updated_at"?: string,"website"?: string | null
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
                },"company_status_events": {
                  Row: {
                    "actor_email": string,"actor_id": string,"at": string,"blocked": boolean,"company_id": string,"id": number,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_email": string,"actor_id": string,"at"?: string,"blocked": boolean,"company_id": string,"id"?: never,"reason": string
                  }
                  Update: {
                    "actor_email"?: string,"actor_id"?: string,"at"?: string,"blocked"?: boolean,"company_id"?: string,"id"?: never,"reason"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_status_events_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"company_subscriptions": {
                  Row: {
                    "anchor_date": string,"as_of": string | null,"cancel_at": string | null,"card_brand": string | null,"card_exp_month": number | null,"card_exp_year": number | null,"card_last4": string | null,"company_id": string,"paid_through": string | null,"past_due_since": string | null,"status": string,"stripe_subscription_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "anchor_date": string,"as_of"?: string | null,"cancel_at"?: string | null,"card_brand"?: string | null,"card_exp_month"?: number | null,"card_exp_year"?: number | null,"card_last4"?: string | null,"company_id": string,"paid_through"?: string | null,"past_due_since"?: string | null,"status": string,"stripe_subscription_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "anchor_date"?: string,"as_of"?: string | null,"cancel_at"?: string | null,"card_brand"?: string | null,"card_exp_month"?: number | null,"card_exp_year"?: number | null,"card_last4"?: string | null,"company_id"?: string,"paid_through"?: string | null,"past_due_since"?: string | null,"status"?: string,"stripe_subscription_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_subscriptions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"company_waitlist": {
                  Row: {
                    "company_id": string,"county_id": string,"created_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"county_id": string,"created_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"county_id"?: string,"created_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_waitlist_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_waitlist_county_id_fkey"
      columns: ["county_id"]
isOneToOne: false
      referencedRelation: "counties"
      referencedColumns: ["id"]
    }
                  ]
                },"contact_events": {
                  Row: {
                    "actor_email": string,"actor_id": string | null,"at": string,"business_id": string,"contact_id": string | null,"detail": string,"id": number,"kind": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"business_id": string,"contact_id"?: string | null,"detail"?: string,"id"?: never,"kind": string
                  }
                  Update: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"business_id"?: string,"contact_id"?: string | null,"detail"?: string,"id"?: never,"kind"?: string
                  }
                  Relationships: [
                    
                  ]
                },"contact_research": {
                  Row: {
                    "business_id": string,"last_searched_on": string | null,"note": string,"recheck_on": string | null,"status": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "business_id": string,"last_searched_on"?: string | null,"note"?: string,"recheck_on"?: string | null,"status": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "business_id"?: string,"last_searched_on"?: string | null,"note"?: string,"recheck_on"?: string | null,"status"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "contact_research_business_id_fkey"
      columns: ["business_id"]
isOneToOne: true
      referencedRelation: "businesses"
      referencedColumns: ["id"]
    }
                  ]
                },"contact_sources": {
                  Row: {
                    "added_at": string,"added_by": string | null,"checked_address": string,"contact_id": string,"id": string,"kind": string,"names_location": boolean,"observed_on": string,"permit_id": string,"source_url": string,"states_title": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"added_by"?: string | null,"checked_address": string,"contact_id": string,"id"?: string,"kind": string,"names_location"?: boolean,"observed_on": string,"permit_id": string,"source_url"?: string,"states_title"?: boolean
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string | null,"checked_address"?: string,"contact_id"?: string,"id"?: string,"kind"?: string,"names_location"?: boolean,"observed_on"?: string,"permit_id"?: string,"source_url"?: string,"states_title"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "contact_sources_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "business_contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "contact_sources_permit_id_fkey"
      columns: ["permit_id"]
isOneToOne: false
      referencedRelation: "permits"
      referencedColumns: ["id"]
    }
                  ]
                },"contact_suppressions": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"kind": string,"reason": string,"value_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"reason"?: string,"value_hash": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"reason"?: string,"value_hash"?: string
                  }
                  Relationships: [
                    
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
                },"county_permit_records": {
                  Row: {
                    "created_at": string,"differences": NonNullable<Json>,"file_name": string,"id": string,"import_id": string,"needs_review": boolean,"permit_id": string,"record": NonNullable<Json>,"reviewed_at": string | null,"reviewed_by": string | null,"reviewer_email": string,"seq": number,"sheet_row": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"differences"?: NonNullable<Json>,"file_name": string,"id"?: string,"import_id": string,"needs_review"?: boolean,"permit_id": string,"record": NonNullable<Json>,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"reviewer_email"?: string,"seq"?: never,"sheet_row": number
                  }
                  Update: {
                    "created_at"?: string,"differences"?: NonNullable<Json>,"file_name"?: string,"id"?: string,"import_id"?: string,"needs_review"?: boolean,"permit_id"?: string,"record"?: NonNullable<Json>,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"reviewer_email"?: string,"seq"?: never,"sheet_row"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "county_permit_records_import_id_fkey"
      columns: ["import_id"]
isOneToOne: false
      referencedRelation: "permit_imports"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "county_permit_records_permit_id_fkey"
      columns: ["permit_id"]
isOneToOne: false
      referencedRelation: "permits"
      referencedColumns: ["id"]
    }
                  ]
                },"early_watch": {
                  Row: {
                    "created_by": string | null,"estimated_opening": string,"permit_id": string,"recheck_on": string,"updated_at": string,"waiting_reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_by"?: string | null,"estimated_opening"?: string,"permit_id": string,"recheck_on": string,"updated_at"?: string,"waiting_reason": string
                  }
                  Update: {
                    "created_by"?: string | null,"estimated_opening"?: string,"permit_id"?: string,"recheck_on"?: string,"updated_at"?: string,"waiting_reason"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "early_watch_permit_id_fkey"
      columns: ["permit_id"]
isOneToOne: true
      referencedRelation: "permits"
      referencedColumns: ["id"]
    }
                  ]
                },"email_events": {
                  Row: {
                    "at": string,"detail": string | null,"event_id": string,"kind": string,"message_id": string,"received_at": string,"send_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "at": string,"detail"?: string | null,"event_id": string,"kind": string,"message_id": string,"received_at"?: string,"send_id"?: string | null
                  }
                  Update: {
                    "at"?: string,"detail"?: string | null,"event_id"?: string,"kind"?: string,"message_id"?: string,"received_at"?: string,"send_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"guarantee_refund_events": {
                  Row: {
                    "actor_id": string | null,"at": string,"attempt": number,"detail": string,"id": number,"refund_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"at"?: string,"attempt": number,"detail"?: string,"id"?: never,"refund_id": string,"status": string
                  }
                  Update: {
                    "actor_id"?: string | null,"at"?: string,"attempt"?: number,"detail"?: string,"id"?: never,"refund_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "guarantee_refund_events_refund_id_fkey"
      columns: ["refund_id"]
isOneToOne: false
      referencedRelation: "guarantee_refunds"
      referencedColumns: ["id"]
    }
                  ]
                },"guarantee_refunds": {
                  Row: {
                    "amount_cents": number,"approved_at": string,"approved_by": string | null,"approved_by_email": string,"as_of": string | null,"attempt": number,"billing_period_id": string,"company_id": string,"email_attempted_at": string | null,"failure_reason": string | null,"id": string,"leads_delivered": number,"note": string | null,"notified_at": string | null,"reference": string | null,"status": string,"stripe_refund_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"approved_at"?: string,"approved_by"?: string | null,"approved_by_email"?: string,"as_of"?: string | null,"attempt"?: number,"billing_period_id": string,"company_id": string,"email_attempted_at"?: string | null,"failure_reason"?: string | null,"id"?: string,"leads_delivered": number,"note"?: string | null,"notified_at"?: string | null,"reference"?: string | null,"status": string,"stripe_refund_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "amount_cents"?: number,"approved_at"?: string,"approved_by"?: string | null,"approved_by_email"?: string,"as_of"?: string | null,"attempt"?: number,"billing_period_id"?: string,"company_id"?: string,"email_attempted_at"?: string | null,"failure_reason"?: string | null,"id"?: string,"leads_delivered"?: number,"note"?: string | null,"notified_at"?: string | null,"reference"?: string | null,"status"?: string,"stripe_refund_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "guarantee_refunds_billing_period_id_fkey"
      columns: ["billing_period_id"]
isOneToOne: true
      referencedRelation: "billing_periods"
      referencedColumns: ["id"]
    }
                  ]
                },"identity_events": {
                  Row: {
                    "actor_email": string,"actor_id": string | null,"at": string,"business_id": string | null,"candidate_id": string | null,"id": number,"kind": string,"note": string,"permit_id": string | null,"snapshot": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"business_id"?: string | null,"candidate_id"?: string | null,"id"?: never,"kind": string,"note"?: string,"permit_id"?: string | null,"snapshot"?: NonNullable<Json>
                  }
                  Update: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"business_id"?: string | null,"candidate_id"?: string | null,"id"?: never,"kind"?: string,"note"?: string,"permit_id"?: string | null,"snapshot"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"lead_assignments": {
                  Row: {
                    "assigned_at": string,"assigned_by": string | null,"assigned_by_email": string,"company_id": string,"delivered": Json | null,"delivered_at": string | null,"id": string,"lead_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_at"?: string,"assigned_by"?: string | null,"assigned_by_email"?: string,"company_id": string,"delivered"?: Json | null,"delivered_at"?: string | null,"id"?: string,"lead_id": string
                  }
                  Update: {
                    "assigned_at"?: string,"assigned_by"?: string | null,"assigned_by_email"?: string,"company_id"?: string,"delivered"?: Json | null,"delivered_at"?: string | null,"id"?: string,"lead_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_assignments_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lead_assignments_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    }
                  ]
                },"lead_concern_events": {
                  Row: {
                    "action": string,"actor_email": string,"actor_id": string | null,"at": string,"id": number,"kind": string,"lead_id": string,"note": string,"signature": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_email"?: string,"actor_id"?: string | null,"at"?: string,"id"?: never,"kind": string,"lead_id": string,"note"?: string,"signature": string
                  }
                  Update: {
                    "action"?: string,"actor_email"?: string,"actor_id"?: string | null,"at"?: string,"id"?: never,"kind"?: string,"lead_id"?: string,"note"?: string,"signature"?: string
                  }
                  Relationships: [
                    
                  ]
                },"lead_contacts": {
                  Row: {
                    "checked_at": string | null,"checked_by": string | null,"lead_id": string,"method": string | null,"source_url": string,"state": string,"type": string,"value": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_at"?: string | null,"checked_by"?: string | null,"lead_id": string,"method"?: string | null,"source_url"?: string,"state"?: string,"type": string,"value"?: string
                  }
                  Update: {
                    "checked_at"?: string | null,"checked_by"?: string | null,"lead_id"?: string,"method"?: string | null,"source_url"?: string,"state"?: string,"type"?: string,"value"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_contacts_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    }
                  ]
                },"lead_disputes": {
                  Row: {
                    "assignment_id": string,"company_id": string,"decided_at": string | null,"decided_by": string | null,"decided_by_email": string | null,"id": string,"lead_id": string,"message": string | null,"opened_at": string,"opened_by": string | null,"outcome": string | null,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assignment_id": string,"company_id": string,"decided_at"?: string | null,"decided_by"?: string | null,"decided_by_email"?: string | null,"id"?: string,"lead_id": string,"message"?: string | null,"opened_at"?: string,"opened_by"?: string | null,"outcome"?: string | null,"reason": string
                  }
                  Update: {
                    "assignment_id"?: string,"company_id"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"decided_by_email"?: string | null,"id"?: string,"lead_id"?: string,"message"?: string | null,"opened_at"?: string,"opened_by"?: string | null,"outcome"?: string | null,"reason"?: string
                  }
                  Relationships: [
                    
                  ]
                },"lead_events": {
                  Row: {
                    "actor_email": string,"actor_id": string | null,"at": string,"id": number,"kind": string,"lead_id": string | null,"permit_ids": (string)[],"reason": string,"snapshot": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"id"?: never,"kind": string,"lead_id"?: string | null,"permit_ids": (string)[],"reason"?: string,"snapshot"?: NonNullable<Json>
                  }
                  Update: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"id"?: never,"kind"?: string,"lead_id"?: string | null,"permit_ids"?: (string)[],"reason"?: string,"snapshot"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"lead_notes": {
                  Row: {
                    "assignment_id": string,"at": string,"author_id": string | null,"body": string,"company_id": string,"id": number
                  }
                  ComputedFields: never
                  Insert: {
                    "assignment_id": string,"at"?: string,"author_id"?: string | null,"body": string,"company_id": string,"id"?: never
                  }
                  Update: {
                    "assignment_id"?: string,"at"?: string,"author_id"?: string | null,"body"?: string,"company_id"?: string,"id"?: never
                  }
                  Relationships: [
                    
                  ]
                },"lead_permits": {
                  Row: {
                    "added_at": string,"added_by": string | null,"lead_id": string,"permit_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "added_at"?: string,"added_by"?: string | null,"lead_id": string,"permit_id": string
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string | null,"lead_id"?: string,"permit_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_permits_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lead_permits_permit_id_fkey"
      columns: ["permit_id"]
isOneToOne: true
      referencedRelation: "permits"
      referencedColumns: ["id"]
    }
                  ]
                },"lead_status_events": {
                  Row: {
                    "actor_id": string | null,"assignment_id": string,"at": string,"company_id": string,"id": number,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"assignment_id": string,"at"?: string,"company_id": string,"id"?: never,"status": string
                  }
                  Update: {
                    "actor_id"?: string | null,"assignment_id"?: string,"at"?: string,"company_id"?: string,"id"?: never,"status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"leads": {
                  Row: {
                    "address_confirmed_at": string | null,"address_confirmed_by": string | null,"ask_for_title": string,"business_name": string,"business_type": string | null,"created_at": string,"created_by": string | null,"details": NonNullable<Json>,"evidence_confirmed_at": string | null,"evidence_confirmed_by": string | null,"evidence_detail": string,"evidence_source": string,"id": string,"invalidated_at": string | null,"invalidated_by": string | null,"invalidated_reason": string,"main_permit_id": string,"qualified_at": string | null,"qualified_by": string | null,"reason": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_confirmed_at"?: string | null,"address_confirmed_by"?: string | null,"ask_for_title"?: string,"business_name"?: string,"business_type"?: string | null,"created_at"?: string,"created_by"?: string | null,"details"?: NonNullable<Json>,"evidence_confirmed_at"?: string | null,"evidence_confirmed_by"?: string | null,"evidence_detail"?: string,"evidence_source"?: string,"id"?: string,"invalidated_at"?: string | null,"invalidated_by"?: string | null,"invalidated_reason"?: string,"main_permit_id": string,"qualified_at"?: string | null,"qualified_by"?: string | null,"reason"?: string,"updated_at"?: string
                  }
                  Update: {
                    "address_confirmed_at"?: string | null,"address_confirmed_by"?: string | null,"ask_for_title"?: string,"business_name"?: string,"business_type"?: string | null,"created_at"?: string,"created_by"?: string | null,"details"?: NonNullable<Json>,"evidence_confirmed_at"?: string | null,"evidence_confirmed_by"?: string | null,"evidence_detail"?: string,"evidence_source"?: string,"id"?: string,"invalidated_at"?: string | null,"invalidated_by"?: string | null,"invalidated_reason"?: string,"main_permit_id"?: string,"qualified_at"?: string | null,"qualified_by"?: string | null,"reason"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "leads_main_permit_belongs"
      columns: ["id","main_permit_id"]
isOneToOne: false
      referencedRelation: "lead_permits"
      referencedColumns: ["lead_id","permit_id"]
    },{
      foreignKeyName: "leads_main_permit_id_fkey"
      columns: ["main_permit_id"]
isOneToOne: false
      referencedRelation: "permits"
      referencedColumns: ["id"]
    }
                  ]
                },"permit_authorities": {
                  Row: {
                    "active": boolean,"county_id": string,"created_at": string,"id": string,"name": string,"source_url": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"county_id": string,"created_at"?: string,"id"?: string,"name": string,"source_url": string
                  }
                  Update: {
                    "active"?: boolean,"county_id"?: string,"created_at"?: string,"id"?: string,"name"?: string,"source_url"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "permit_authorities_county_id_fkey"
      columns: ["county_id"]
isOneToOne: false
      referencedRelation: "counties"
      referencedColumns: ["id"]
    }
                  ]
                },"permit_authority_aliases": {
                  Row: {
                    "alias": string,"authority_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alias": string,"authority_id": string
                  }
                  Update: {
                    "alias"?: string,"authority_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "permit_authority_aliases_authority_id_fkey"
      columns: ["authority_id"]
isOneToOne: false
      referencedRelation: "permit_authorities"
      referencedColumns: ["id"]
    }
                  ]
                },"permit_edits": {
                  Row: {
                    "changes": NonNullable<Json>,"edited_at": string,"edited_by": string | null,"editor_email": string,"id": number,"kind": string,"permit_id": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changes": NonNullable<Json>,"edited_at"?: string,"edited_by"?: string | null,"editor_email"?: string,"id"?: never,"kind"?: string,"permit_id": string,"reason"?: string
                  }
                  Update: {
                    "changes"?: NonNullable<Json>,"edited_at"?: string,"edited_by"?: string | null,"editor_email"?: string,"id"?: never,"kind"?: string,"permit_id"?: string,"reason"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "permit_edits_permit_id_fkey"
      columns: ["permit_id"]
isOneToOne: false
      referencedRelation: "permits"
      referencedColumns: ["id"]
    }
                  ]
                },"permit_imports": {
                  Row: {
                    "changed_count": number,"duplicate_count": number,"failed_count": number,"file_name": string,"file_sha256": string | null,"format": string,"id": string,"imported_at": string,"imported_by": string | null,"imported_count": number,"importer_email": string,"invalid_count": number,"left_out_count": number,"removed_skipped_count": number,"source_url": string
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_count"?: number,"duplicate_count": number,"failed_count": number,"file_name"?: string,"file_sha256"?: string | null,"format"?: string,"id"?: string,"imported_at"?: string,"imported_by"?: string | null,"imported_count": number,"importer_email"?: string,"invalid_count": number,"left_out_count"?: number,"removed_skipped_count"?: number,"source_url"?: string
                  }
                  Update: {
                    "changed_count"?: number,"duplicate_count"?: number,"failed_count"?: number,"file_name"?: string,"file_sha256"?: string | null,"format"?: string,"id"?: string,"imported_at"?: string,"imported_by"?: string | null,"imported_count"?: number,"importer_email"?: string,"invalid_count"?: number,"left_out_count"?: number,"removed_skipped_count"?: number,"source_url"?: string
                  }
                  Relationships: [
                    
                  ]
                },"permits": {
                  Row: {
                    "address": string,"applicant": string,"city": string,"county_id": string,"created_at": string,"created_by": string | null,"description": string,"id": string,"import_id": string | null,"issue_date": string,"issuing_authority_id": string,"permit_number": string,"project_type": string,"removed_at": string | null,"research_status": string,"search_text": string | null,"source_url": string,"updated_at": string,"display_status": string | null
                  }
                  ComputedFields: "display_status"
                  Insert: {
                    "address": string,"applicant"?: string,"city": string,"county_id": string,"created_at"?: string,"created_by"?: string | null,"description": string,"id"?: string,"import_id"?: string | null,"issue_date": string,"issuing_authority_id": string,"permit_number": string,"project_type": string,"removed_at"?: string | null,"research_status"?: string,"search_text"?: never,"source_url": string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string,"applicant"?: string,"city"?: string,"county_id"?: string,"created_at"?: string,"created_by"?: string | null,"description"?: string,"id"?: string,"import_id"?: string | null,"issue_date"?: string,"issuing_authority_id"?: string,"permit_number"?: string,"project_type"?: string,"removed_at"?: string | null,"research_status"?: string,"search_text"?: never,"source_url"?: string,"updated_at"?: string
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
    },{
      foreignKeyName: "permits_import_id_fkey"
      columns: ["import_id"]
isOneToOne: false
      referencedRelation: "permit_imports"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "permits_issuing_authority_id_fkey"
      columns: ["issuing_authority_id"]
isOneToOne: false
      referencedRelation: "permit_authorities"
      referencedColumns: ["id"]
    }
                  ]
                },"pipeline_runs": {
                  Row: {
                    "finished_at": string | null,"id": string,"seq": number,"started_at": string,"trigger": string
                  }
                  ComputedFields: never
                  Insert: {
                    "finished_at"?: string | null,"id"?: string,"seq"?: never,"started_at"?: string,"trigger": string
                  }
                  Update: {
                    "finished_at"?: string | null,"id"?: string,"seq"?: never,"started_at"?: string,"trigger"?: string
                  }
                  Relationships: [
                    
                  ]
                },"pipeline_setting_events": {
                  Row: {
                    "actor_email": string,"actor_id": string | null,"at": string,"auto_matching": boolean,"id": number,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"auto_matching": boolean,"id"?: never,"reason": string
                  }
                  Update: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"auto_matching"?: boolean,"id"?: never,"reason"?: string
                  }
                  Relationships: [
                    
                  ]
                },"pipeline_settings": {
                  Row: {
                    "auto_matching": boolean,"one": boolean,"updated_at": string,"updated_by_email": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auto_matching"?: boolean,"one"?: boolean,"updated_at"?: string,"updated_by_email"?: string
                  }
                  Update: {
                    "auto_matching"?: boolean,"one"?: boolean,"updated_at"?: string,"updated_by_email"?: string
                  }
                  Relationships: [
                    
                  ]
                },"pipeline_steps": {
                  Row: {
                    "at": string,"attempts": number,"counts": NonNullable<Json>,"detail": string,"duration_ms": number,"id": number,"outcome": string,"run_id": string,"stage": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"attempts"?: number,"counts"?: NonNullable<Json>,"detail"?: string,"duration_ms"?: number,"id"?: never,"outcome": string,"run_id": string,"stage": string
                  }
                  Update: {
                    "at"?: string,"attempts"?: number,"counts"?: NonNullable<Json>,"detail"?: string,"duration_ms"?: number,"id"?: never,"outcome"?: string,"run_id"?: string,"stage"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pipeline_steps_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "pipeline_runs"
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
                },"report_automation": {
                  Row: {
                    "enabled": boolean,"one": boolean,"updated_at": string,"updated_by_email": string
                  }
                  ComputedFields: never
                  Insert: {
                    "enabled"?: boolean,"one"?: boolean,"updated_at"?: string,"updated_by_email"?: string
                  }
                  Update: {
                    "enabled"?: boolean,"one"?: boolean,"updated_at"?: string,"updated_by_email"?: string
                  }
                  Relationships: [
                    
                  ]
                },"report_automation_events": {
                  Row: {
                    "actor_email": string,"actor_id": string | null,"at": string,"company_id": string | null,"id": number,"kind": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"company_id"?: string | null,"id"?: never,"kind": string,"reason"?: string
                  }
                  Update: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"company_id"?: string | null,"id"?: never,"kind"?: string,"reason"?: string
                  }
                  Relationships: [
                    
                  ]
                },"report_job_results": {
                  Row: {
                    "at": string,"company_id": string,"detail": string,"id": number,"outcome": string,"run_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"company_id": string,"detail"?: string,"id"?: never,"outcome": string,"run_id": string
                  }
                  Update: {
                    "at"?: string,"company_id"?: string,"detail"?: string,"id"?: never,"outcome"?: string,"run_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "report_job_results_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "report_job_runs"
      referencedColumns: ["id"]
    }
                  ]
                },"report_job_runs": {
                  Row: {
                    "enabled": boolean,"finished_at": string | null,"id": string,"started_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "enabled": boolean,"finished_at"?: string | null,"id"?: string,"started_at"?: string
                  }
                  Update: {
                    "enabled"?: boolean,"finished_at"?: string | null,"id"?: string,"started_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"report_pauses": {
                  Row: {
                    "at": string,"company_id": string,"paused_by_email": string,"reason": string
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"company_id": string,"paused_by_email"?: string,"reason": string
                  }
                  Update: {
                    "at"?: string,"company_id"?: string,"paused_by_email"?: string,"reason"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "report_pauses_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"report_send_items": {
                  Row: {
                    "assignment_id": string,"lead": NonNullable<Json>,"lead_id": string,"send_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assignment_id": string,"lead": NonNullable<Json>,"lead_id": string,"send_id": string
                  }
                  Update: {
                    "assignment_id"?: string,"lead"?: NonNullable<Json>,"lead_id"?: string,"send_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "report_send_items_send_id_fkey"
      columns: ["send_id"]
isOneToOne: false
      referencedRelation: "report_sends"
      referencedColumns: ["id"]
    }
                  ]
                },"report_sends": {
                  Row: {
                    "attempt_open": boolean,"attempts": number,"body_text": string,"company_id": string,"created_at": string,"created_by": string | null,"created_by_email": string,"first_attempt_at": string | null,"html": string,"id": string,"intro": string | null,"last_attempt_at": string | null,"last_error": string | null,"lead_count": number,"link_key": string | null,"may_have_left": boolean,"number": number,"period_next_starts_on": string,"period_starts_on": string,"provider_message_id": string | null,"recipient_email": string,"resolution_event_id": string | null,"resolution_evidence": string | null,"resolution_note": string | null,"resolved_by_email": string | null,"sent_at": string | null,"status": string,"subject": string,"uncertain_before": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "attempt_open"?: boolean,"attempts"?: number,"body_text": string,"company_id": string,"created_at"?: string,"created_by"?: string | null,"created_by_email"?: string,"first_attempt_at"?: string | null,"html": string,"id"?: string,"intro"?: string | null,"last_attempt_at"?: string | null,"last_error"?: string | null,"lead_count": number,"link_key"?: string | null,"may_have_left"?: boolean,"number": number,"period_next_starts_on": string,"period_starts_on": string,"provider_message_id"?: string | null,"recipient_email": string,"resolution_event_id"?: string | null,"resolution_evidence"?: string | null,"resolution_note"?: string | null,"resolved_by_email"?: string | null,"sent_at"?: string | null,"status"?: string,"subject": string,"uncertain_before"?: boolean
                  }
                  Update: {
                    "attempt_open"?: boolean,"attempts"?: number,"body_text"?: string,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"created_by_email"?: string,"first_attempt_at"?: string | null,"html"?: string,"id"?: string,"intro"?: string | null,"last_attempt_at"?: string | null,"last_error"?: string | null,"lead_count"?: number,"link_key"?: string | null,"may_have_left"?: boolean,"number"?: number,"period_next_starts_on"?: string,"period_starts_on"?: string,"provider_message_id"?: string | null,"recipient_email"?: string,"resolution_event_id"?: string | null,"resolution_evidence"?: string | null,"resolution_note"?: string | null,"resolved_by_email"?: string | null,"sent_at"?: string | null,"status"?: string,"subject"?: string,"uncertain_before"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"reports": {
                  Row: {
                    "company_id": string,"id": string,"intro": string | null,"updated_at": string,"updated_by": string | null,"updated_by_email": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"id"?: string,"intro"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"updated_by_email"?: string,"version"?: number
                  }
                  Update: {
                    "company_id"?: string,"id"?: string,"intro"?: string | null,"updated_at"?: string,"updated_by"?: string | null,"updated_by_email"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "reports_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"research_findings": {
                  Row: {
                    "business_name": string,"candidate_id": string | null,"checked_at": string,"failed": boolean,"failure": string,"grade": string | null,"input_hash": string,"matches": NonNullable<Json>,"permit_id": string,"reasons": (string)[],"rules_version": string,"run_id": string,"served": string
                  }
                  ComputedFields: never
                  Insert: {
                    "business_name"?: string,"candidate_id"?: string | null,"checked_at"?: string,"failed"?: boolean,"failure"?: string,"grade"?: string | null,"input_hash": string,"matches"?: NonNullable<Json>,"permit_id": string,"reasons"?: (string)[],"rules_version": string,"run_id": string,"served"?: string
                  }
                  Update: {
                    "business_name"?: string,"candidate_id"?: string | null,"checked_at"?: string,"failed"?: boolean,"failure"?: string,"grade"?: string | null,"input_hash"?: string,"matches"?: NonNullable<Json>,"permit_id"?: string,"reasons"?: (string)[],"rules_version"?: string,"run_id"?: string,"served"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "research_findings_candidate_id_fkey"
      columns: ["candidate_id"]
isOneToOne: false
      referencedRelation: "business_candidates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "research_findings_permit_id_fkey"
      columns: ["permit_id"]
isOneToOne: true
      referencedRelation: "permits"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "research_findings_run_id_fkey"
      columns: ["run_id"]
isOneToOne: false
      referencedRelation: "research_runs"
      referencedColumns: ["id"]
    }
                  ]
                },"research_runs": {
                  Row: {
                    "counts": NonNullable<Json>,"errors": NonNullable<Json>,"id": string,"rules_version": string,"seq": number,"started_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "counts"?: NonNullable<Json>,"errors"?: NonNullable<Json>,"id"?: string,"rules_version": string,"seq"?: never,"started_at"?: string
                  }
                  Update: {
                    "counts"?: NonNullable<Json>,"errors"?: NonNullable<Json>,"id"?: string,"rules_version"?: string,"seq"?: never,"started_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"source_listings": {
                  Row: {
                    "category": string,"city": string,"email": string,"id": number,"license": string,"name": string,"origin": string,"phone": string,"provider": string,"record_id": string,"served": string,"snapshot_id": string,"street": string,"updated_on": string | null,"website": string,"zip": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: string,"city"?: string,"email"?: string,"id"?: never,"license": string,"name": string,"origin": string,"phone"?: string,"provider": string,"record_id": string,"served": string,"snapshot_id": string,"street": string,"updated_on"?: string | null,"website"?: string,"zip"?: string
                  }
                  Update: {
                    "category"?: string,"city"?: string,"email"?: string,"id"?: never,"license"?: string,"name"?: string,"origin"?: string,"phone"?: string,"provider"?: string,"record_id"?: string,"served"?: string,"snapshot_id"?: string,"street"?: string,"updated_on"?: string | null,"website"?: string,"zip"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "source_listings_snapshot_id_fkey"
      columns: ["snapshot_id"]
isOneToOne: false
      referencedRelation: "source_snapshots"
      referencedColumns: ["id"]
    }
                  ]
                },"source_snapshots": {
                  Row: {
                    "checksum": string,"id": string,"license": string,"loaded_at": string,"provider": string,"raw_count": number,"record_count": number,"release": string,"seq": number
                  }
                  ComputedFields: never
                  Insert: {
                    "checksum": string,"id"?: string,"license": string,"loaded_at"?: string,"provider": string,"raw_count": number,"record_count": number,"release": string,"seq"?: never
                  }
                  Update: {
                    "checksum"?: string,"id"?: string,"license"?: string,"loaded_at"?: string,"provider"?: string,"raw_count"?: number,"record_count"?: number,"release"?: string,"seq"?: never
                  }
                  Relationships: [
                    
                  ]
                },"stripe_events": {
                  Row: {
                    "event_id": string,"received_at": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "event_id": string,"received_at"?: string,"type": string
                  }
                  Update: {
                    "event_id"?: string,"received_at"?: string,"type"?: string
                  }
                  Relationships: [
                    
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
                },"value_assessments": {
                  Row: {
                    "actor_email": string,"actor_id": string | null,"at": string,"id": string,"permit_id": string,"rationale": string,"seq": number,"source": string,"tags": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"id"?: string,"permit_id": string,"rationale": string,"seq"?: never,"source": string,"tags": (string)[]
                  }
                  Update: {
                    "actor_email"?: string,"actor_id"?: string | null,"at"?: string,"id"?: string,"permit_id"?: string,"rationale"?: string,"seq"?: never,"source"?: string,"tags"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "value_assessments_permit_id_fkey"
      columns: ["permit_id"]
isOneToOne: false
      referencedRelation: "permits"
      referencedColumns: ["id"]
    }
                  ]
                },"verification_records": {
                  Row: {
                    "actor_email": string,"actor_id": string | null,"address_seen": string,"at": string,"checked_address": string,"contact_type": string,"dimension": string,"id": string,"method": string,"name_seen": string,"note": string,"observed_on": string,"outcome": string,"permit_id": string,"previous_outcome": string,"seq": number,"source_url": string,"spoke_with": string,"suite_seen": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_email"?: string,"actor_id"?: string | null,"address_seen"?: string,"at"?: string,"checked_address": string,"contact_type"?: string,"dimension": string,"id"?: string,"method"?: string,"name_seen"?: string,"note"?: string,"observed_on": string,"outcome": string,"permit_id": string,"previous_outcome"?: string,"seq"?: never,"source_url"?: string,"spoke_with"?: string,"suite_seen"?: string
                  }
                  Update: {
                    "actor_email"?: string,"actor_id"?: string | null,"address_seen"?: string,"at"?: string,"checked_address"?: string,"contact_type"?: string,"dimension"?: string,"id"?: string,"method"?: string,"name_seen"?: string,"note"?: string,"observed_on"?: string,"outcome"?: string,"permit_id"?: string,"previous_outcome"?: string,"seq"?: never,"source_url"?: string,"spoke_with"?: string,"suite_seen"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "verification_records_permit_id_fkey"
      columns: ["permit_id"]
isOneToOne: false
      referencedRelation: "permits"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "account_status":
{ Args: { "company": Omit<Database["public"]['Tables']["companies"]['Row'], Database["public"]['Tables']["companies"]['ComputedFields']> }; Returns: string
                           },
"add_business_candidate":
{ Args: { "p_business_id": string,"p_permit_id": string,"p_values": Json }; Returns: Json
                           },
"add_business_contact":
{ Args: { "p_business_id": string,"p_permit_id": string,"p_values": Json }; Returns: Json
                           },
"add_contact_source":
{ Args: { "p_contact_id": string,"p_permit_id": string,"p_values": Json }; Returns: string
                           },
"add_identity_evidence":
{ Args: { "p_candidate_id": string,"p_values": Json }; Returns: string
                           },
"add_lead_note":
{ Args: { "p_body": string,"p_id": string }; Returns: string
                           },
"allow_report_retry":
{ Args: { "p_company_id": string }; Returns: string
                           },
"approve_lead":
{ Args: { "p_checked": string,"p_lead_id": string,"p_version": string }; Returns: Json
                           },
"approve_refund":
{ Args: { "p_period_id": string }; Returns: Json
                           },
"assess_value":
{ Args: { "p_permit_id": string,"p_values": Json }; Returns: string
                           },
"assign_companies":
{ Args: { "p_companies": (string)[],"p_lead_id": string,"p_version": string }; Returns: string
                           },
"assign_lead":
{ Args: { "p_company_id": string,"p_lead_id": string,"p_version": string }; Returns: string
                           },
"attach_permit":
{ Args: { "p_confirmed_status"?: string,"p_lead_id": string,"p_permit_id": string,"p_version": string }; Returns: string
                           },
"auto_assign":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"begin_report_send":
{ Args: { "p_company_id": string,"p_fingerprint": string,"p_html": string,"p_subject": string,"p_text": string }; Returns: Json
                           },
"billing_overview":
{ Args: Record<PropertyKey, never>; Returns: {
              "access": string,"blocked": boolean,"cancel_at": string,"company_id": string,"company_name": string,"delivered": number,"ends_at": string,"plan_cents": number,"starts_at": string
            }[]
                           },
"claim_send":
{ Args: { "p_proof": string,"p_send_id": string }; Returns: Json
                           },
"company_search":
{ Args: { "company": Omit<Database["public"]['Tables']["companies"]['Row'], Database["public"]['Tables']["companies"]['ComputedFields']> }; Returns: string
                           },
"contact_context":
{ Args: { "p_permit_id": string }; Returns: Json
                           },
"correct_permit":
{ Args: { "p_id": string,"p_reason": string,"p_values": Json,"p_version": string }; Returns: string
                           },
"create_my_company":
{ Args: { "p_company_name": string,"p_full_name": string }; Returns: string
                           },
"decide_business_candidate":
{ Args: { "p_candidate_id": string,"p_note": string,"p_role": string,"p_status": string,"p_version": string }; Returns: string
                           },
"decide_dispute":
{ Args: { "p_dispute_id": string,"p_message": string,"p_outcome": string }; Returns: string
                           },
"describe_business":
{ Args: { "p_id": string,"p_values": Json,"p_version": string }; Returns: string
                           },
"detach_permit":
{ Args: { "p_lead_id": string,"p_permit_id": string,"p_version": string }; Returns: string
                           },
"display_status":
{ Args: { "permit": Omit<Database["public"]['Tables']["permits"]['Row'], Database["public"]['Tables']["permits"]['ComputedFields']> }; Returns: string
                           },
"erase_contact":
{ Args: { "p_contact_id": string,"p_version": string }; Returns: string
                           },
"flag_contact":
{ Args: { "p_contact_id": string,"p_flag": string,"p_reason": string,"p_version": string }; Returns: string
                           },
"identity_context":
{ Args: { "p_permit_id": string }; Returns: Json
                           },
"identity_lead_overlaps":
{ Args: Record<PropertyKey, never>; Returns: {
              "business_id": string,"first_name": string,"first_permit": string,"second_name": string,"second_permit": string
            }[]
                           },
"identity_shared_locations":
{ Args: Record<PropertyKey, never>; Returns: {
              "first_id": string,"second_id": string
            }[]
                           },
"import_county_permits":
{ Args: { "p_authority_id": string,"p_commit": boolean,"p_file_name": string,"p_file_sha256": string,"p_rows": Json,"p_source_url": string }; Returns: Json
                           },
"import_permits":
{ Args: { "p_commit": boolean,"p_file_name"?: string,"p_invalid"?: number,"p_rows": Json }; Returns: {
              "outcome": string,"row_number": number
            }[]
                           },
"is_suppressed":
{ Args: { "p_kind": string,"p_value": string }; Returns: boolean
                           },
"job_accepted":
{ Args: { "p_at": number,"p_job_proof": string,"p_message_id": string,"p_proof": string,"p_send_id": string }; Returns: string
                           },
"job_begin":
{ Args: { "p_at": number,"p_company_id": string,"p_fingerprint": string,"p_html": string,"p_number": number,"p_proof": string,"p_subject": string,"p_text": string }; Returns: Json
                           },
"job_claim":
{ Args: { "p_at": number,"p_job_proof": string,"p_proof": string,"p_send_id": string }; Returns: Json
                           },
"job_draft":
{ Args: { "p_at": number,"p_company_id": string,"p_proof": string }; Returns: Json
                           },
"job_failed":
{ Args: { "p_at": number,"p_error": string,"p_job_proof": string,"p_proof": string,"p_rejected": boolean,"p_send_id": string }; Returns: string
                           },
"job_note":
{ Args: { "p_at": number,"p_company_id": string,"p_detail": string,"p_outcome": string,"p_proof": string,"p_run_id": string }; Returns: undefined
                           },
"job_start":
{ Args: { "p_at": number,"p_proof": string }; Returns: Json
                           },
"lead_conflicts":
{ Args: { "p_permit_id": string }; Returns: {
              "address": string,"blocks": boolean,"business_name": string,"city": string,"lead_id": string,"permit_id": string
            }[]
                           },
"lead_review":
{ Args: { "p_lead_id"?: string }; Returns: {
              "checked": string,"companies": Json,"concerns": Json,"county_live": boolean,"duplicate": boolean,"facts": Json,"lead_id": string,"missing": (string)[],"permit_id": string,"qualified_at": string,"spots": number,"version": string
            }[]
                           },
"load_source_snapshot":
{ Args: { "p_checksum": string,"p_force"?: boolean,"p_license": string,"p_provider": string,"p_raw_count": number,"p_release": string,"p_rows": Json }; Returns: Json
                           },
"mark_businesses_different":
{ Args: { "p_a": string,"p_b": string }; Returns: string
                           },
"mark_lead_incorrect":
{ Args: { "p_lead_id": string,"p_reason": string,"p_version": string }; Returns: string
                           },
"match_conflicts":
{ Args: Record<PropertyKey, never>; Returns: {
              "business_name": string,"eligible": number,"lead_id": string,"spots": number
            }[]
                           },
"matching_companies":
{ Args: { "p_lead_id": string }; Returns: {
              "assigned_at": string,"assignment_id": string,"company_id": string,"counties": (string)[],"days_left": number,"delivered_at": string,"delivered_leads": number,"name": string,"problem": string,"specialties": (string)[],"waiting_leads": number
            }[]
                           },
"merge_businesses":
{ Args: { "p_from": string,"p_into": string }; Returns: string
                           },
"my_leads":
{ Args: Record<PropertyKey, never>; Returns: {
              "business_name": string,"business_type": string,"can_dispute": boolean,"city": string,"county": string,"delivered_at": string,"dispute_message": string,"dispute_opened_at": string,"dispute_outcome": string,"dispute_reason": string,"dispute_until": string,"has_email": boolean,"has_name": boolean,"has_phone": boolean,"id": string,"incorrect": boolean,"issue_date": string,"lead": Json,"permit_number": string,"project_type": string,"search_text": string,"status": string
            }[]
                           },
"my_overview":
{ Args: Record<PropertyKey, never>; Returns: {
              "access": string,"cancel_at": string,"card_brand": string,"card_exp_month": number,"card_exp_year": number,"card_last4": string,"delivered_leads": number,"period_ends_at": string,"period_starts_at": string,"reports_sent": number,"status": string
            }[]
                           },
"my_refunds":
{ Args: Record<PropertyKey, never>; Returns: {
              "amount_cents": number,"delivered": number,"ends_at": string,"period_id": string,"starts_at": string,"status": string,"updated_at": string
            }[]
                           },
"my_reports":
{ Args: Record<PropertyKey, never>; Returns: {
              "assignment_ids": (string)[],"email_problem": boolean,"id": string,"intro": string,"link_key": string,"number": number,"period_leads": number,"period_next_starts_on": string,"period_starts_on": string,"prepared_at": string,"sent_at": string
            }[]
                           },
"open_dispute":
{ Args: { "p_id": string,"p_reason": string }; Returns: string
                           },
"permits_nearby":
{ Args: { "p_permit_id": string }; Returns: {
              "address": string,"city": string,"permit_id": string,"permit_number": string
            }[]
                           },
"pipeline_finish":
{ Args: { "p_run_id": string }; Returns: undefined
                           },
"pipeline_start":
{ Args: { "p_trigger": string }; Returns: Json
                           },
"pipeline_step":
{ Args: { "p_attempts": number,"p_counts": Json,"p_detail": string,"p_duration_ms": number,"p_outcome": string,"p_run_id": string,"p_stage": string }; Returns: undefined
                           },
"qualify_lead":
{ Args: { "p_lead_id": string,"p_version": string }; Returns: Json
                           },
"queue_for_verification":
{ Args: { "p_numbers": (string)[] }; Returns: Json
                           },
"receive_email_event":
{ Args: { "p_event_id": string,"p_payload": string,"p_signature": string,"p_timestamp": string }; Returns: string
                           },
"record_billing":
{ Args: { "p_payload": string,"p_proof": string }; Returns: Json
                           },
"record_contact_search":
{ Args: { "p_business_id": string,"p_note": string,"p_recheck_on": string,"p_status": string }; Returns: string
                           },
"record_send_accepted":
{ Args: { "p_message_id": string,"p_proof": string,"p_send_id": string }; Returns: string
                           },
"record_send_failure":
{ Args: { "p_error": string,"p_proof": string,"p_rejected": boolean,"p_send_id": string }; Returns: string
                           },
"record_verification":
{ Args: { "p_permit_id": string,"p_values": Json }; Returns: string
                           },
"refund_log":
{ Args: Record<PropertyKey, never>; Returns: {
              "amount_cents": number,"approved_by_email": string,"attempt": number,"company_id": string,"company_name": string,"delivered": number,"ends_at": string,"failure_reason": string,"hold": string,"id": string,"note": string,"period_id": string,"reference": string,"starts_at": string,"status": string,"updated_at": string
            }[]
                           },
"refunds_due":
{ Args: Record<PropertyKey, never>; Returns: {
              "amount_cents": number,"company_id": string,"company_name": string,"delivered": number,"ends_at": string,"hold": string,"period_id": string,"starts_at": string
            }[]
                           },
"remove_assignment":
{ Args: { "p_assignment_id": string }; Returns: string
                           },
"remove_imported_permits":
{ Args: { "p_import_id"?: string,"p_permit_id"?: string,"p_reason": string }; Returns: number
                           },
"reopen_research":
{ Args: { "p_permit_id": string,"p_reason": string,"p_version": string }; Returns: string
                           },
"report_companies":
{ Args: { "p_company_id"?: string }; Returns: {
              "access": string,"blocked": boolean,"company_id": string,"delivered_leads": number,"held_leads": number,"name": string,"onboarded": boolean,"period_ends_at": string,"period_starts_at": string,"ready_leads": number,"recipient_email": string,"recipient_name": string,"reports_sent": number
            }[]
                           },
"report_draft":
{ Args: { "p_company_id": string }; Returns: Json
                           },
"report_items":
{ Args: { "p_company_id": string }; Returns: {
              "assignment_id": string,"lead": Json,"lead_id": string,"problem": string
            }[]
                           },
"resolve_send":
{ Args: { "p_evidence": string,"p_note": string,"p_send_id": string,"p_sent": boolean }; Returns: string
                           },
"retry_refund":
{ Args: { "p_refund_id": string }; Returns: string
                           },
"review_concern":
{ Args: { "p_kind": string,"p_lead_id": string,"p_note": string,"p_signature": string }; Returns: string
                           },
"review_county_change":
{ Args: { "p_id": string }; Returns: boolean
                           },
"save_company_settings":
{ Args: { "p_counties": (string)[],"p_employee_range": string,"p_name": string,"p_phone": string,"p_specialties": (string)[],"p_version": string,"p_waitlist": (string)[],"p_website": string }; Returns: string
                           },
"save_report_intro":
{ Args: { "p_company_id": string,"p_intro": string,"p_version": number }; Returns: string
                           },
"save_research":
{ Args: { "p_permit_id": string,"p_values": Json,"p_version": string }; Returns: Json
                           },
"save_research_findings":
{ Args: { "p_counts": Json,"p_errors": Json,"p_findings": Json,"p_rules": string }; Returns: Json
                           },
"sending_ready":
{ Args: { "p_proof": string }; Returns: boolean
                           },
"set_auto_matching":
{ Args: { "p_enabled": boolean,"p_reason": string }; Returns: string
                           },
"set_billing_secret":
{ Args: { "p_secret": string }; Returns: undefined
                           },
"set_company_block":
{ Args: { "p_blocked": boolean,"p_company_id": string,"p_reason": string }; Returns: string
                           },
"set_email_webhook_secret":
{ Args: { "p_secret": string }; Returns: undefined
                           },
"set_lead_status":
{ Args: { "p_from": string,"p_id": string,"p_to": string }; Returns: Json
                           },
"set_main_permit":
{ Args: { "p_lead_id": string,"p_permit_id": string,"p_version": string }; Returns: string
                           },
"set_report_automation":
{ Args: { "p_enabled": boolean,"p_reason": string }; Returns: string
                           },
"set_report_pause":
{ Args: { "p_company_id": string,"p_paused": boolean,"p_reason": string }; Returns: string
                           },
"set_research_aside":
{ Args: { "p_permit_id": string,"p_status": string,"p_values": Json,"p_version": string }; Returns: string
                           },
"set_sending_secret":
{ Args: { "p_secret": string }; Returns: undefined
                           },
"settle_refund":
{ Args: { "p_note": string,"p_period_id": string,"p_reference": string }; Returns: string
                           },
"similar_leads":
{ Args: { "p_permit_id": string }; Returns: {
              "address": string,"business_name": string,"city": string,"lead_id": string,"same_location": boolean,"status": string
            }[]
                           },
"unmerge_business":
{ Args: { "p_id": string }; Returns: string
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
