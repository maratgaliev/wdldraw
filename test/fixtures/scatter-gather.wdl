version 1.1

task align {
  input {
    File fastq
    File reference
  }

  command <<<
    bwa mem ~{reference} ~{fastq} | samtools sort -o aligned.bam
  >>>

  output {
    File bam = "aligned.bam"
  }

  runtime {
    container: "biocontainers/bwa:0.7.17"
  }
}

task mark_duplicates {
  input {
    File bam
  }

  command <<<
    gatk MarkDuplicates -I ~{bam} -O deduped.bam -M metrics.txt
  >>>

  output {
    File deduped_bam = "deduped.bam"
    File metrics = "metrics.txt"
  }

  runtime {
    container: "broadinstitute/gatk:4.4.0.0"
  }
}

task call_variants {
  input {
    File bam
    File reference
  }

  command <<<
    gatk HaplotypeCaller -I ~{bam} -R ~{reference} -O variants.vcf
  >>>

  output {
    File vcf = "variants.vcf"
  }

  runtime {
    container: "broadinstitute/gatk:4.4.0.0"
  }
}

task merge_vcfs {
  input {
    Array[File] vcfs
  }

  command <<<
    gatk MergeVcfs ~{sep=" -I " vcfs} -O merged.vcf
  >>>

  output {
    File merged_vcf = "merged.vcf"
  }

  runtime {
    container: "broadinstitute/gatk:4.4.0.0"
  }
}

task filter_variants {
  input {
    File vcf
  }

  command <<<
    gatk VariantFiltration -V ~{vcf} --filter-expression "QD < 2.0" --filter-name "LowQD" -O filtered.vcf
  >>>

  output {
    File filtered_vcf = "filtered.vcf"
  }

  runtime {
    container: "broadinstitute/gatk:4.4.0.0"
  }
}

workflow variant_calling_pipeline {
  input {
    Array[File] samples
    File reference
    Boolean run_filtering = true
  }

  scatter (sample in samples) {
    call align { input: fastq = sample, reference = reference }
    call mark_duplicates { input: bam = align.bam }
    call call_variants { input: bam = mark_duplicates.deduped_bam, reference = reference }
  }

  call merge_vcfs { input: vcfs = call_variants.vcf }

  if (run_filtering) {
    call filter_variants { input: vcf = merge_vcfs.merged_vcf }
  }

  output {
    File final_vcf = select_first([filter_variants.filtered_vcf, merge_vcfs.merged_vcf])
  }
}
